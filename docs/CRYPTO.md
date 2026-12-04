# Request signing

State-changing requests under `/ledger` are authenticated with an RSA request
signature in addition to the normal bearer JWT. The tenant is taken from the
verified JWT; the request cannot select a different tenant by supplying its own
organization ID.

## Signing format

Sign the exact UTF-8 bytes of:

```text
<timestamp>.<raw request body>
```

The timestamp is the value sent in `X-Timestamp`. Unix time in seconds is
recommended. The period is a literal byte, and the body must be byte-for-byte
identical to the JSON sent over HTTP (including whitespace and property order).
The server verifies this content with RSA-SHA256, equivalent to
RSASSA-PKCS1-v1_5 with SHA-256. The base64-encoded signature is sent in
`X-Signature`.

The server accepts timestamps no more than five minutes old or 30 seconds in
the future. Sign each request independently; a successfully used signature
cannot be replayed.

The Node helper prints the headers and a curl example:

```sh
node clients/sign.node.js path/to/client-private.pem '{"amount":19.95,"currency":"USD"}'
```

`LEDGER_GUARD_PRIVATE_KEY` can be used instead of the key-path argument, and
`LEDGER_GUARD_URL` sets the API origin. The browser example's `signRequest`
imports the supplied PKCS8 PEM and returns the base64 signature; pass the exact
serialized body string so its signed bytes match the HTTP request.

## Registering a public key

Create a client key pair; the private key must remain with the client:

```sh
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out client-private.pem
openssl pkey -in client-private.pem -pubout -out client-public.pem
```

Using a bearer JWT for the tenant, register the PEM-encoded public key:

```sh
curl -X POST http://localhost:3000/api/v1/crypto/public-key \
  -H "Authorization: Bearer $LEDGER_GUARD_TOKEN" \
  -H "Content-Type: application/json" \
  --data-binary "{\"publicKeyPem\":\"$(awk '{printf \"%s\\n\", $0}' client-public.pem)\"}"
```

The endpoint is also available at `/crypto/public-key`. It validates the key
and binds it to the tenant from the JWT. A successful registration returns
`201`. Never send the private key to this endpoint.

## Headers and errors

Signed `POST`, `PUT`, and `DELETE` requests under `/ledger` require:

| Header | Value |
| --- | --- |
| `X-Timestamp` | The timestamp string included in the signed message |
| `X-Signature` | Base64 RSA-SHA256 signature of timestamp, period, and raw body |

Requests also need the regular `Authorization: Bearer ...` header. The
`/ledger/charge` route additionally requires `Idempotency-Key`.

| HTTP status | Error code | Meaning |
| --- | --- | --- |
| 400 | `MISSING_SIGNATURE_HEADERS` | `X-Signature` or `X-Timestamp` is missing |
| 400 | `MISSING_IDEMPOTENCY_KEY` | Charge request has no idempotency key |
| 401 | `UNAUTHORIZED` | Invalid/expired timestamp, unregistered key, invalid signature, or invalid JWT |
| 409 | `REPLAY_DETECTED` | The same signature was already accepted |
| 503 | `SERVICE_UNAVAILABLE` | Public-key lookup or replay protection is unavailable |
| 400 | `VALIDATION_ERROR` | Public-key registration payload or key is invalid |

Invalid signatures and unavailable tenant keys deliberately share the same
generic `UNAUTHORIZED` response.

## Zero-knowledge intent

This design supports a zero-knowledge-style separation of signing authority:
the server stores and uses only each tenant's public key, and never receives or
stores the client's private key. The private key remains on the client and is
used to prove authorization for the exact request body. This does not mean the
server cannot see request data: it receives the JSON body and can process its
contents, but it does not receive private keys or other client-held signing
secrets.
