import type { Workspace } from "./model";

export const sample: Workspace = {
  root: "Sample workspace",
  preview: true,
  warnings: [],
  repos: [
    {
      path: "acme-web",
      branch: "feat/session-refresh",
      files: [
        {
          path: "src/lib/auth/session.ts",
          status: "M",
          stage: "Unstaged",
          patch: `@@ -18,12 +18,17 @@ export async function getSession() {
   const session = await store.get(sessionId)
   if (!session) return null

-  const expired = session.expiresAt < Date.now()
-  if (expired) return null
+  const now = Date.now()
+  const expiresIn = session.expiresAt - now
+
+  if (expiresIn <= 0) {
+    await store.delete(sessionId)
+    return null
+  }

-  if (session.expiresAt - Date.now() < 60000) {
-    await refreshSession(session)
+  if (expiresIn < REFRESH_THRESHOLD) {
+    return await refreshSession(session)
   }

   return session
 }`.replaceAll("\n\n", "\n \n"),
        },
        {
          path: "src/hooks/useSession.ts",
          status: "A",
          stage: "Untracked",
          patch: `@@ -0,0 +1,10 @@
+import { useQuery } from '@tanstack/react-query'
+import { getSession } from '@/lib/auth/session'
+
+export function useSession() {
+  return useQuery({
+    queryKey: ['session'],
+    queryFn: getSession,
+    staleTime: 30_000,
+  })
+}`,
        },
        {
          path: "src/components/AuthProvider.tsx",
          status: "M",
          stage: "Unstaged",
          patch: `@@ -1,7 +1,8 @@
-import { useAuth } from '@/hooks/useAuth'
+import { useSession } from '@/hooks/useSession'
 import { AuthContext } from './AuthContext'

 export function AuthProvider({ children }: Props) {
-  const session = useAuth()
+  const { data: session, isPending } = useSession()
+  if (isPending) return <Spinner />
   return <AuthContext value={session}>{children}</AuthContext>
 }`.replaceAll("\n\n", "\n \n"),
        },
        {
          path: "src/middleware.ts",
          status: "M",
          stage: "Staged",
          patch: `@@ -6,4 +6,7 @@
 export async function middleware(request: Request) {
-  return next(request)
+  const session = await getSession()
+  if (!session) return redirect('/login')
+
+  return next(request, { session })
 }
 `,
        },
        {
          path: "src/lib/auth/constants.ts",
          status: "A",
          stage: "Staged",
          patch: `@@ -0,0 +1,5 @@
+const MINUTE = 60_000
+
+export const REFRESH_THRESHOLD = 5 * MINUTE
+export const SESSION_DURATION = 60 * MINUTE
+export const SESSION_COOKIE = 'acme.session'`,
        },
        {
          path: "src/styles/login.css",
          status: "M",
          stage: "Unstaged",
          patch: `@@ -14,5 +14,6 @@
 .login-form {
   display: grid;
-  gap: 1rem;
+  gap: 1.25rem;
+  padding: 2rem;
   width: 100%;
 }`,
        },
        {
          path: "src/utils/legacyAuth.ts",
          status: "D",
          stage: "Staged",
          patch: `@@ -1,5 +0,0 @@
-export function isExpired(token: Token) {
-  if (!token) return true
-
-  return token.expiresAt < Date.now()
-}`,
        },
        {
          path: "docs/session-refresh.md",
          status: "A",
          stage: "Untracked",
          patch: `@@ -0,0 +1,25 @@
+# Session refresh
+
+Sessions now refresh **before** they expire instead of failing the next request.
+
+## How it works
+
+1. \`getSession()\` loads the session from the store.
+2. Expired sessions are deleted and return \`null\`.
+3. Sessions within \`REFRESH_THRESHOLD\` are refreshed and returned.
+
+| Setting | Default | Notes |
+| --- | --- | --- |
+| \`REFRESH_THRESHOLD\` | 60 s | Window before expiry |
+| \`SESSION_TTL\` | 24 h | Set in \`constants.ts\` |
+
+> Clients using \`legacyAuth\` must migrate before this ships.
+
+\`\`\`ts
+const session = await getSession();
+if (!session) redirect("/login");
+\`\`\`
+
+- [x] Delete expired sessions
+- [x] Refresh near expiry
+- [ ] Add metrics for refresh failures`,
        },
        {
          path: "package.json",
          status: "M",
          stage: "Unstaged",
          patch: `@@ -12,4 +12,5 @@
   "dependencies": {
+    "@tanstack/react-query": "^5.0.0",
     "react": "^19.0.0",
     "react-dom": "^19.0.0"
   }`,
        },
      ],
    },
    {
      path: "acme-api",
      branch: "main",
      files: [
        {
          path: "src/main.rs",
          status: "M",
          stage: "Unstaged",
          patch: `@@ -1,4 +1,5 @@
 fn main() {
-    let port = 3000;
+    let port = std::env::var("PORT")
+        .unwrap_or_else(|_| "3000".into());
     println!("Listening on {port}");
 }`,
        },
      ],
    },
  ],
};
