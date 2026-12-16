// SPDX-License-Identifier: MIT OR Apache-2.0
// HAND-WRITTEN. The bindings declared in cloudflare.config.ts, and the Workers
// runtime types, are GENERATED into `.cloudflare/types/index.d.ts` (gitignored;
// `astro check`, `astro build` or `pnpm generate-types` writes it). Only what the
// generator cannot know belongs here.
declare namespace Cloudflare {
	interface Env {
		// A Worker SECRET: set on the account, never declared in cloudflare.config.ts.
		PURGE_SECRET: string;
		// Cross-script: the class is in thinkersjournal-api, so the generated type is
		// an untyped DurableObjectNamespace with no RPC methods. This adds the one
		// method the purge page calls. It comes FIRST so its `getByName` wins.
		SECURITY_COUNTER: { getByName(name: string): import("@thinkersjournal/shared").SecurityCounterRpc } & DurableObjectNamespace;
	}
}
