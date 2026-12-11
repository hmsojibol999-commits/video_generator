// Lock for the live branch: tools work on dev, and only ship (with passing CI) may change main.
export const WORK_BRANCH = "dev";
export const CI_CHECK = "Typecheck and test";

export const shortBranch = (name: string): string => name.trim().replace(/^(refs\/)?heads\//, "");

export function assertWritable(branch: string, main: string): void {
  if (shortBranch(branch) === shortBranch(main)) {
    throw new Error(`${main} is locked. Work on ${WORK_BRANCH}, then use ship.`);
  }
}

type CheckRun = { name: string; status: string; conclusion: string | null };

// Only the real CI job counts; other successful workflow runs on the same commit do not.
export const ciPassed = (runs: CheckRun[]): boolean =>
  runs.some((r) => r.name === CI_CHECK && r.status === "completed" && r.conclusion === "success");
