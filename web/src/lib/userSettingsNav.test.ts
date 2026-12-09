// @vitest-environment node

import { describe, expect, it } from "vitest";

import {
  ADMIN_ONLY_SETTINGS_PATHS,
  USER_SETTINGS_GROUPS,
  visibleUserSettingsGroups,
  type UserSettingsNavAccess,
} from "./userSettingsNav";

const ALL_PATHS = USER_SETTINGS_GROUPS.flatMap((group) => group.items.map((item) => item.path));

const fullAccess: UserSettingsNavAccess = {
  canManageProfiles: false,
  requestsEnabled: true,
  actingAdmin: false,
  apiKeys: { userKeysEnabled: false, holdsKeys: false },
};

function visiblePaths(access: Partial<UserSettingsNavAccess>): string[] {
  return visibleUserSettingsGroups({ ...fullAccess, ...access }).flatMap((group) =>
    group.items.map((item) => item.path),
  );
}

describe("visibleUserSettingsGroups", () => {
  it.each([
    ["a profile while user keys are off", false, false, false],
    ["a profile while user keys are on", true, false, true],
    ["a profile that still holds keys", false, true, true],
  ])("lists API Keys for %s: %s", (_, userKeysEnabled, holdsKeys, listed) => {
    const paths = visiblePaths({
      canManageProfiles: true,
      apiKeys: { userKeysEnabled, holdsKeys },
    });
    expect(paths.includes("api-keys")).toBe(listed);
  });

  it("offers an administrator every settings page", () => {
    const paths = visiblePaths({
      canManageProfiles: true,
      actingAdmin: true,
      apiKeys: { userKeysEnabled: true, holdsKeys: true },
    });
    expect([...paths].sort()).toEqual([...ALL_PATHS].sort());
  });

  it("withholds the admin-only pages from a profile viewer", () => {
    const paths = visiblePaths(fullAccess);
    for (const path of ADMIN_ONLY_SETTINGS_PATHS) {
      expect(paths).not.toContain(path);
    }
  });

  it("keeps the pages a viewer still has to reach", () => {
    // How things play, how subtitles look, their own devices, and their alerts.
    expect(visiblePaths(fullAccess)).toEqual(
      expect.arrayContaining(["playback", "subtitle-appearance", "devices", "notifications"]),
    );
  });

  it("does not let a primary profile through the admin gate", () => {
    // canManageProfiles covers Profiles and Account for a household parent. It
    // must not also re-open the admin-only pages, which are role-gated.
    const paths = visiblePaths({ ...fullAccess, canManageProfiles: true });
    for (const path of ADMIN_ONLY_SETTINGS_PATHS) {
      expect(paths).not.toContain(path);
    }
    expect(paths).toEqual(expect.arrayContaining(["profiles", "account"]));
  });

  it("drops the requests page when the server has requests turned off", () => {
    const on = visiblePaths({ ...fullAccess, actingAdmin: true });
    const off = visiblePaths({ ...fullAccess, actingAdmin: true, requestsEnabled: false });
    expect(on).toContain("requests");
    expect(off).not.toContain("requests");
  });
});
