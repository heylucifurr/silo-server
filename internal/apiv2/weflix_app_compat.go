package apiv2

import (
	"context"
	"encoding/json"
	"strings"
)

// Installed WeFlix apps (Android and Apple builds up to December 2026) read a
// card's `availability` as text: how a Most Anticipated slide reads. Upstream
// later took that member for the season-count badge, an object, and the slide's
// state moved to `anticipated_availability`. An object there fails the app's
// decode of the whole row, and a missing value makes an Android app offer Play
// on a title the library lacks.
//
// Until the apps read the new member, a request from one gets the old shape:
// the text on an anticipated slide, and never the badge object. Everyone else
// gets the documented contract.

// weflixAppNamePrefix starts the X-Silo-Client value of every WeFlix app
// ("weflix iPhone", "weflix Apple TV"). The web app calls itself "Silo Web".
const weflixAppNamePrefix = "weflix"

// readsTextAvailability reports whether the request comes from a WeFlix app.
func readsTextAvailability(ctx context.Context) bool {
	r := requestFrom(ctx)
	if r == nil {
		return false
	}
	name := strings.ToLower(strings.TrimSpace(r.Header.Get("X-Silo-Client")))
	return strings.HasPrefix(name, weflixAppNamePrefix)
}

// withTextAvailability gives a section card the shape a WeFlix app reads.
func withTextAvailability(item *CatalogItem) {
	item.Availability = nil
	if item.AnticipatedAvailability != "" {
		item.Availability = &CatalogAvailability{text: item.AnticipatedAvailability}
	}
}

// MarshalJSON writes the documented object, or the text of a card built for a
// WeFlix app.
func (a CatalogAvailability) MarshalJSON() ([]byte, error) {
	if a.text != "" {
		return json.Marshal(a.text)
	}
	type object CatalogAvailability
	return json.Marshal(object(a))
}
