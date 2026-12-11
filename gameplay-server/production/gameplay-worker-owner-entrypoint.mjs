import { WorkerEntrypoint } from "cloudflare:workers";
import { issueInviteFromOwnerPanel } from "./invited-owner-service.mjs";

// The configured public HTTP Worker is unchanged. This named RPC entrypoint
// is reachable only through a Cloudflare service binding, never from fetch.
export { default } from "../src/worker.js";

export class OwnerInviteEntrypoint extends WorkerEntrypoint {
  issueOwnerInvite(serviceCredential, expiresInMs) {
    return issueInviteFromOwnerPanel(this.env, serviceCredential, expiresInMs);
  }
}
