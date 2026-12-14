# LedgerGuard frontend

React/Vite client for the Express API. Copy `.env.example` to `.env` and set
`VITE_API_URL` and `VITE_SOCKET_URL` for the backend origin.

The app uses session storage for the JWT, user context, and generated tenant
signing private key. Each browser tab has independent auth and Zustand data;
signing keys and cached page state are cleared when signing out. The tenant
comes from the verified JWT, while Socket.IO joins the tenant room from that
same token.

The Transactions page can generate a 2048-bit RSA-SHA256 key pair, register its
public key with the authenticated tenant, and use the private key to sign
charge requests. Charges send amounts in minor units to match the backend
transaction service. Keep the browser key setup in a secure frontend origin.

Run `npm install` and `npm run dev` from this directory.
