# Gavalter AI

Gavalter AI is a mobile-ready web app, installable PWA, and Capacitor Android
app. Its CRM, secure login, two-factor authentication, business data, and
Google Sheets integration use the included Node.js API server.

## Run locally

Requirements: Bun and Node.js 20.19+ or 22.12+.

```sh
bun install --frozen-lockfile
cp .env.example .env
# Set the required credentials and service configuration in .env.
bun run build
bun start
```

The server listens on port `3000` by default. Local development with hot reload is available with `bun run dev`.

## Build and install the Android APK

Every push to `main`, pull request, and manual workflow run builds an
installable debug APK. Download `gavalter-ai-android-debug` from that run's
**Artifacts** section, then install `app-debug.apk` on Android. A debug APK is
for direct installation and testing; Google Play distribution needs a
separately signed release build.

Set the repository Actions variable `GAVALTER_API_URL` to the HTTPS origin of
the separately hosted API before building. If it is unset, the APK asks for
the API address on its sign-in screen. The API must be reachable over HTTPS
and configured with the required server secrets and shared Supabase storage;
GitHub Actions builds the APK but does not host that API.

The existing PWA can still be installed by opening the HTTPS-hosted app in
Android Chrome and choosing **Install app**. On iPhone or iPad, use Safari's
**Share** → **Add to Home Screen** flow.

## Production build

```sh
bun run build
bun start
```

`bun start` serves the production `dist` build and API from the same origin.
For a separate API deployment, configure `PORT`, authentication settings,
Supabase URL/keys, and other required server environment variables. Keep
service-role keys and signing credentials in the hosting provider or GitHub
Actions secrets, never in the app bundle or source.

The API can be containerized for a host that supports Docker:

```sh
docker build -t gavalter-ai-api .
docker run --name gavalter-ai-api --env-file .env -p 3000:3000 gavalter-ai-api
```

Use persistent shared Supabase storage for business-wide data; the local JSON
store is not a multi-device database.
