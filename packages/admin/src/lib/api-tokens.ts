import type { ApiTokenCreated, ApiTokenList } from "@pp/common"
import { apiFetch } from "./api-client.js"

export interface TokensApi {
  list: () => Promise<ApiTokenList>
  create: (input: {
    name: string
    expiresInDays: number
  }) => Promise<ApiTokenCreated>
  revoke: (id: string) => Promise<void>
}

export const apiTokensApi: TokensApi = {
  list: () =>
    apiFetch<ApiTokenList>("/admin/api-tokens", { cache: "no-store" }),
  create: (input) =>
    apiFetch<ApiTokenCreated>("/admin/api-tokens", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  revoke: async (id) => {
    await apiFetch(`/admin/api-tokens/${encodeURIComponent(id)}`, {
      method: "DELETE",
    })
  },
}
