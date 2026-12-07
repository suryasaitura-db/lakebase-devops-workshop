#!/usr/bin/env python3
"""run_workflow_locally.py - execute the `run:` steps of a GitHub Actions job on this machine.

Test harness only (not part of the CI pattern). It mimics the runner closely enough to prove the
shell steps work end to end against a live Lakebase project:
  - env is layered workflow -> job -> step, with ${{ ... }} expressions resolved from --ctx values
  - each step runs as `bash --noprofile --norc -eo pipefail` (the `shell: bash` default)
  - $GITHUB_ENV, $GITHUB_PATH, $GITHUB_OUTPUT, $GITHUB_STEP_SUMMARY and $RUNNER_TEMP work like on a runner
  - `if:` supports always(), success(), failure(), ==, !=, &&, || over github.* and steps.*.outcome
  - `uses:` steps are skipped (the tools they install must already be on PATH)
  - values passed to ::add-mask:: are replaced with *** in the printed log

    python tools/run_workflow_locally.py .github/workflows/lakebase-pr.yml lakebase-branch \
        --ctx github.event.pull_request.number=7 --ctx vars.LAKEBASE_PROJECT=my-proj \
        --skip "Install the Postgres 18 client" --drop-empty-env
"""
from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys
import tempfile
import time

import yaml

EXPR = re.compile(r"\$\{\{\s*(.*?)\s*\}\}")


class Ctx:
    def __init__(self, flat: dict):
        self.flat = flat
        self.steps: dict[str, str] = {}
        self.failed = False

    def lookup(self, path: str) -> str:
        m = re.fullmatch(r"steps\.([\w-]+)\.outcome", path)
        if m:
            return self.steps.get(m.group(1), "")
        return self.flat.get(path, "")

    def sub(self, text: str) -> str:
        return EXPR.sub(lambda m: str(self.eval(m.group(1))), text)

    def eval(self, expr: str):
        expr = expr.strip()
        py = re.sub(r"'([^']*)'", lambda m: repr(m.group(1)), expr)
        py = py.replace("&&", " and ").replace("||", " or ")
        py = re.sub(r"!(?!=)", " not ", py)
        py = py.replace("always()", "True").replace("success()", "(not _failed)").replace("failure()", "_failed")
        py = re.sub(r"\b(github|steps|vars|secrets|env)(\.[\w.-]+)+",
                    lambda m: repr(self.lookup(m.group(0))), py)
        return eval(py, {"__builtins__": {}}, {"_failed": self.failed})


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("workflow")
    ap.add_argument("job")
    ap.add_argument("--ctx", action="append", default=[], help="dotted.path=value for ${{ }} and if:")
    ap.add_argument("--skip", action="append", default=[], help="skip steps whose name starts with this")
    ap.add_argument("--drop-empty-env", action="store_true",
                    help="unset env vars that resolve to '' (e.g. secrets not available locally)")
    ap.add_argument("--cwd", default=".")
    a = ap.parse_args()

    wf = yaml.safe_load(open(a.workflow))
    job = wf["jobs"][a.job]
    ctx = Ctx(dict(kv.split("=", 1) for kv in a.ctx))
    if "if" in job and not ctx.eval(str(job["if"])):
        print(f"job {a.job}: if: {job['if']} -> false, nothing to run")
        return 0

    tmp = tempfile.mkdtemp(prefix="gha-")
    files = {k: os.path.join(tmp, k.lower()) for k in ("GITHUB_ENV", "GITHUB_PATH", "GITHUB_OUTPUT", "GITHUB_STEP_SUMMARY")}
    for f in files.values():
        open(f, "w").close()
    masks: list[str] = []
    base_env = {**os.environ, **files, "RUNNER_TEMP": tmp, "CI": "true", "GITHUB_ACTIONS": "true"}

    def layered(*envs) -> dict:
        out = dict(base_env)
        for e in envs:
            for k, v in (e or {}).items():
                val = ctx.sub(str(v))
                if val == "" and a.drop_empty_env:
                    out.pop(k, None)
                else:
                    out[k] = val
        for line in open(files["GITHUB_ENV"]):  # KEY=VALUE lines written by earlier steps
            if "=" in line:
                k, v = line.rstrip("\n").split("=", 1)
                out[k] = v
        extra = [p.strip() for p in open(files["GITHUB_PATH"]) if p.strip()]
        out["PATH"] = ":".join(extra[::-1] + [out["PATH"]])
        return out

    rc_total = 0
    for i, step in enumerate(job["steps"], 1):
        name = step.get("name") or step.get("uses") or step.get("run", "").splitlines()[0]
        cond = step.get("if", "success()")
        if "uses" in step:
            print(f"\n## step {i}: {name}\n   SKIPPED (uses: action; provided locally)")
            continue
        if any(name.startswith(s) for s in a.skip):
            print(f"\n## step {i}: {name}\n   SKIPPED (--skip: not runnable on this machine)")
            continue
        if not ctx.eval(str(cond)):
            print(f"\n## step {i}: {name}\n   SKIPPED (if: {cond})")
            ctx.steps[step.get("id", f"_{i}")] = "skipped"
            continue
        env = layered(wf.get("env"), job.get("env"), step.get("env"))
        script = ctx.sub(step["run"])
        t0 = time.time()
        p = subprocess.run(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", script],
                           env=env, cwd=a.cwd, capture_output=True, text=True)
        out = (p.stdout + p.stderr).rstrip()
        masks += re.findall(r"::add-mask::(\S+)", out)
        for m in masks:
            out = out.replace(m, "***")
        outcome = "success" if p.returncode == 0 else "failure"
        ctx.steps[step.get("id", f"_{i}")] = outcome
        if p.returncode:
            ctx.failed, rc_total = True, 1
        print(f"\n## step {i}: {name}\n   exit={p.returncode} ({outcome}) in {time.time() - t0:.1f}s")
        for line in out.splitlines():
            print("   | " + line)
    print(f"\n## job {a.job}: {'FAILED' if rc_total else 'SUCCEEDED'}; step summary file: {files['GITHUB_STEP_SUMMARY']}")
    return rc_total


if __name__ == "__main__":
    sys.exit(main())
