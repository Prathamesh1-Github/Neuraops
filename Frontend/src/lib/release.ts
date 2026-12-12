import { moduleOf, type ModuleKey, type ModuleView } from './session';

/**
 * Modules a built report needs that this release of NeuraOps does not offer (empty when none). Such a report is
 * treated like a planned one: the API refuses it for every role, so it is not listed as available.
 */
export function unreleasedModulesOf(
  r: { implemented: boolean; blockedBy: string[] },
  module: (key: ModuleKey) => ModuleView | undefined,
): ModuleView[] {
  if (!r.implemented) return [];
  return r.blockedBy
    .map((p) => module(moduleOf(p)))
    .filter((m): m is ModuleView => !!m && !!m.release && !m.release.available);
}
