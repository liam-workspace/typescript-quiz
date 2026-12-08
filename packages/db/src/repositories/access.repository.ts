/**
 * The ONE definition of "this learner may see this quiz". `studentParam` is a
 * positional parameter such as `$4`. Used by the library list, the brief (and
 * through it the offline bundle) and the start of a NEW attempt; never when
 * resuming or syncing, so nothing a child did is lost by hiding a quiz later.
 * Plan 2's archive filter is ANDed beside this, not folded into it.
 */
export function visibleToStudentSql(testAlias: string, studentParam: string): string {
  return `(${testAlias}.visibility = 'everyone' OR EXISTS (
    SELECT 1 FROM test_assignment visible_ta
     WHERE visible_ta.test_id = ${testAlias}.id
       AND visible_ta.student_id = ${studentParam}::uuid))`
}
