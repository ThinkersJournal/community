// SPDX-License-Identifier: MIT OR Apache-2.0
// M3.5: the one-time GitHub authorisation that proves which installation is the linking person's own.
import { ApiCredential, type FetchCtx } from "@thinkersjournal/shared";
import { describe, expect, it } from "vitest";

import { authorizeUrl, exchangeCode, findOwnInstallation, githubLinkConfig } from "../src/auth/github-oauth";

const CONFIG = { clientId: "Iv1.abc", clientSecret: "shh", slug: "app" };
const ALL = {
  GITHUB_APP_ID: "1",
  GITHUB_APP_PRIVATE_KEY: "k",
  GITHUB_PUBLIC_INSTALLATION_ID: "2",
  GITHUB_APP_CLIENT_ID: "Iv1.abc",
  GITHUB_APP_CLIENT_SECRET: "shh",
  GITHUB_APP_SLUG: "app",
};

function door(user: unknown, installations: unknown): FetchCtx {
  return {
    async fetch(url) {
      const body = String(url).endsWith("/user") ? user : installations;
      return { status: 200, finalUrl: String(url), contentType: "application/json", headers: {}, body: JSON.stringify(body), truncated: false };
    },
  };
}
const me = { id: 10 };
const own = (over: Record<string, unknown>) => ({ installations: [{ id: 77, account: { id: 10, type: "User" }, ...over }] });
const credential = new ApiCredential("Bearer", "ghu_x");

describe("githubLinkConfig", () => {
  it("is on only with every setting", () => {
    expect(githubLinkConfig(ALL as unknown as Env)).toEqual(CONFIG);
    for (const name of Object.keys(ALL)) {
      expect(githubLinkConfig({ ...ALL, [name]: "" } as unknown as Env), name).toBeNull();
    }
  });
});

describe("authorizeUrl", () => {
  it("carries the client id, the state and an S256 challenge, never the secret", () => {
    const url = authorizeUrl(CONFIG, "st", "ch");
    expect(url).toBe("https://github.com/login/oauth/authorize?client_id=Iv1.abc&state=st&code_challenge=ch&code_challenge_method=S256");
  });
});

describe("exchangeCode", () => {
  it("POSTs to the constant URL without following redirects and returns the token as a credential", async () => {
    const seen: Array<{ url: string; init: RequestInit | undefined }> = [];
    const got = await exchangeCode(CONFIG, "c", "v", async (url, init) => {
      seen.push({ url: String(url), init: init as RequestInit });
      return Response.json({ access_token: "ghu_x" });
    });
    expect(got?.reveal()).toBe("Bearer ghu_x");
    expect(seen[0]?.url).toBe("https://github.com/login/oauth/access_token");
    expect(seen[0]?.init?.redirect).toBe("manual");
  });

  it.each([
    ["a redirect", () => new Response(null, { status: 302 })],
    ["an error body", () => Response.json({ error: "bad_verification_code" })],
    ["a network failure", () => Promise.reject(new Error("down"))],
  ])("%s is null", async (_n, answer) => {
    expect(await exchangeCode(CONFIG, "c", "v", async () => answer())).toBeNull();
  });
});

describe("findOwnInstallation", () => {
  it("takes the installation on the user's own personal account", async () => {
    expect(await findOwnInstallation(door(me, own({})), credential)).toEqual({ ok: true, installationId: 77, githubUserId: 10 });
  });

  it.each([
    ["an organisation's", own({ account: { id: 10, type: "Organization" } })],
    ["another user's", own({ account: { id: 11, type: "User" } })],
    ["none", { installations: [] }],
  ])("%s installation is not linked", async (_n, list) => {
    expect(await findOwnInstallation(door(me, list), credential)).toEqual({ ok: false, reason: "not_installed" });
  });

  it("an unreadable answer is an upstream failure", async () => {
    expect(await findOwnInstallation(door({}, own({})), credential)).toEqual({ ok: false, reason: "upstream" });
  });
});
