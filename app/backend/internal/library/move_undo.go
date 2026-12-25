package library

import (
	"fmt"
	"strings"
)

// undoMove puts the Files a failed move already moved (done) back where they
// were. The Library still has them in the old folder, so the title stays
// whole there and the move can be tried again. It returns err, why the move
// failed, with any File that could not go back named after it.
func undoMove(p MovePlan, done []MoveStep, err error) error {
	var stuck []string
	for i := len(done) - 1; i >= 0; i-- {
		if back := moveFile(done[i].To, done[i].From); back != nil {
			stuck = append(stuck, fmt.Sprintf("%s (%v)", done[i].To, back))
		}
	}
	if len(done) > 0 && p.ToDir != p.toRoot {
		removeEmptyTree(p.ToDir)
	}
	if len(stuck) > 0 {
		return fmt.Errorf("%w; these files could not be put back: %s", err, strings.Join(stuck, ", "))
	}
	return err
}
