package mediaservers

import (
	"context"
	"database/sql"
	"slices"
	"testing"
	"time"

	"github.com/HolyArrs/holyarrs/app/backend/internal/core/database"
	domain "github.com/HolyArrs/holyarrs/app/backend/internal/core/model"
	"github.com/HolyArrs/holyarrs/app/backend/internal/mediafiles"
)

// fileOn is one row of a movie's files: how old it is, and its state.
type fileOn struct {
	days  int
	state string
	role  string
}

// Never watched and added at least counts from the file, not from when the
// title was added: a movie wanted for 200 days whose file came an hour ago
// stays, and stays out of every other rule for its first day.
func TestCleanupAddedCountsFromTheMoviesFile(t *testing.T) {
	never := CleanupConditions{AddedUnwatchedDays: intp(30)}
	asked := CleanupConditions{AskedBy: []int64{9}}
	for _, c := range []struct {
		name  string
		title int // days since the title was added
		files []fileOn
		rule  CleanupConditions
		goes  bool
	}{
		{"the file came today", 200, []fileOn{{0, "present", "main"}}, never, false},
		{"the file is as old as the title", 200, []fileOn{{200, "present", "main"}}, never, true},
		{"the file is old enough, the title older", 200, []fileOn{{31, "present", "main"}}, never, true},
		{"the file is a day short", 200, []fileOn{{29, "present", "main"}}, never, false},
		{"a better copy starts the count again", 200, []fileOn{{200, "replaced", "main"}, {5, "present", "main"}}, never, false},
		{"a deleted file does not count for the next one", 200, []fileOn{{200, "gone", "main"}, {5, "present", "main"}}, never, false},
		{"a new subtitle does not start it again", 200, []fileOn{{200, "present", "main"}, {1, "present", "subtitle"}}, never, true},
		{"a file older than its title counts from the title", 5, []fileOn{{200, "present", "main"}}, never, false},
		{"another rule leaves a file that came today", 200, []fileOn{{0, "present", "main"}}, asked, false},
		{"another rule takes a file from days ago", 200, []fileOn{{5, "present", "main"}}, asked, true},
	} {
		t.Run(c.name, func(t *testing.T) {
			w, _, cl, calls := cleanupWorld(t, 8)
			ctx := context.Background()
			id := addMovie(t, w, "Long wanted")
			cl.AskedBy = func(context.Context) (map[int64][]int64, error) { return map[int64][]int64{id: {9}}, nil }
			ago := func(days int) string { return database.FormatTime(time.Now().AddDate(0, 0, -days)) }
			err := w.s.Write(ctx, func(tx *sql.Tx) error {
				if _, err := tx.Exec("UPDATE titles SET created_at = ? WHERE id = ?", ago(c.title), id); err != nil {
					return err
				}
				var ver int64
				if err := tx.QueryRow("SELECT id FROM versions WHERE title_id = ?", id).Scan(&ver); err != nil {
					return err
				}
				if _, err := tx.Exec("DELETE FROM files WHERE version_id = ?", ver); err != nil {
					return err
				}
				for _, f := range c.files {
					added, _ := time.Parse(database.TimeLayout, ago(f.days))
					row := &mediafiles.File{SlotIDs: []int64{}, VersionID: ver, RelativePath: "x/" + f.state + f.role, Size: 100, AddedAt: added,
						Languages: []string{}, MediaInfo: map[string]any{}, Origin: "imported", PlacedBy: "none", Role: f.role, State: f.state}
					if _, err := database.Insert(tx, "files", row, domain.System); err != nil {
						return err
					}
				}
				return nil
			})
			if err != nil {
				t.Fatal(err)
			}
			saveRule(t, w, CleanupRule{GraceDays: 0, Conditions: c.rule})
			if _, err := cl.Run(ctx, domain.System); err != nil {
				t.Fatal(err)
			}
			went := slices.ContainsFunc(*calls, func(k removeCall) bool { return k.apply && k.id == id })
			if went != c.goes {
				t.Fatalf("deleted %v, want %v", went, c.goes)
			}
		})
	}
}

// A show counts from the oldest file its numbered episodes have: one whose
// first episode came today stays, one that keeps getting episodes still goes,
// and a special from long ago does not make the first episode look old.
func TestCleanupAddedCountsFromTheShowsFirstEpisode(t *testing.T) {
	now := time.Now().UTC()
	for _, c := range []struct {
		name string
		ages []int // days since each episode's file came
		want int   // the age the show counts as
	}{
		{"every episode came today", []int{0, 0, 0}, 0},
		{"still airing", []int{90, 8, 0}, 90},
		{"an old special", []int{0, 0, -1}, 0},
	} {
		t.Run(c.name, func(t *testing.T) {
			w, _, _ := mineWorld(t)
			ctx := context.Background()
			var show int64
			if err := w.s.Read().QueryRow("SELECT id FROM titles WHERE kind = 'show'").Scan(&show); err != nil {
				t.Fatal(err)
			}
			ids := withEpisodes(t, w, show, 1000, [2]int{1, 1}, [2]int{1, 2}, [2]int{1, 3})
			err := w.s.Write(ctx, func(tx *sql.Tx) error {
				if _, err := tx.Exec("UPDATE titles SET created_at = ?", database.FormatTime(now.AddDate(0, 0, -200))); err != nil {
					return err
				}
				for i, age := range c.ages {
					if age < 0 { // a special from 150 days ago
						age = 150
						if _, err := tx.Exec("UPDATE items SET numbers = json_set(numbers, '$.season', 0) WHERE id = ?", ids[i]); err != nil {
							return err
						}
					}
					if _, err := tx.Exec("UPDATE files SET added_at = ? WHERE id = (SELECT file_id FROM slots WHERE item_id = ?)",
						database.FormatTime(now.AddDate(0, 0, -age)), ids[i]); err != nil {
						return err
					}
				}
				return nil
			})
			if err != nil {
				t.Fatal(err)
			}
			got, err := mediafiles.CleanupCandidates(ctx, w.s.Read())
			if err != nil || len(got) != 1 {
				t.Fatalf("%+v %v", got, err)
			}
			if want := now.AddDate(0, 0, -c.want); !got[0].AddedAt.Equal(want) {
				t.Fatalf("counts from %v, want %v", got[0].AddedAt, want)
			}
		})
	}
}
