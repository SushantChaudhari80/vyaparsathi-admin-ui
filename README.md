# VyaparSathi Admin UI

Standalone Angular 21 admin portal for the existing VyaparSathi backend. The portal uses the same API host and `/api/v1` endpoints as the Flutter application.

## Admin workflows

- **Orders:** list/search/filter, view retailer and delivery details, item totals and status history, advance the supported status sequence (`PLACED` → `CONFIRMED` → `PROCESSING` → `READY_FOR_DISPATCH` → `DISPATCHED` → `DELIVERED`), and record order payments.
- **Products:** list/search, create and edit products with category, unit, price, description, brand and optional image, and delete products.
- **Retailers:** list/search retailer accounts and create a retailer with the same required business/contact/address/password fields as the Flutter app.
- **Payments:** review all or retailer-specific payment history with date and activity filters, view retailer outstanding dues, and record collections by Cash, UPI, Bank transfer, or Cheque.
- **Portfolio:** summarize total orders, sales, and dues with 14-day order/sales charts and a six-month sales chart.

## Run and build

```powershell
npm ci
npm start
npm run build
```

The development server is available at `http://localhost:4200`. In development, `/api/v1` is proxied to the Flutter app's API host, avoiding browser CORS for local development. The production build is written to `dist/vyaparsathi-admin-ui`.

## Authentication and API

- Production API base URL matches the Flutter app: `https://vyaparsathi-36yd.onrender.com/api/v1`. Local development uses the `/api/v1` proxy configured in `proxy.conf.json`.
- Login uses `POST /api/v1/auth/login` with `mobileNumber` and `password`; the UI requires the returned user role to be `ADMIN`.
- JWT and refresh token are kept in browser `sessionStorage` (cleared when the browser tab session ends). Protected API requests use `Authorization: Bearer <accessToken>`.
- A `401` triggers one refresh attempt using `POST /api/v1/auth/refresh`; the original request is retried once. Logout calls `POST /api/v1/auth/logout`.
- Admin operations call the existing `/api/v1/admin/orders`, `/api/v1/admin/products`, `/api/v1/admin/retailers`, and `/api/v1/admin/payments` routes, plus their corresponding detail/action routes.

## Pre-production deployment checks

1. The development proxy only applies to `ng serve`. For a deployed static UI calling the API directly, configure the API CORS allow-list to include the deployed admin UI origin, or configure a same-origin reverse proxy on the deployment host. Browser CORS does not apply to the development server's server-to-server proxy request.
2. Deploy the production build as a static SPA and configure the web server to serve `index.html` for client-side routes such as `/admin` and `/login`.
3. Confirm the pre-production API host is intended. The endpoint currently matches the Flutter app's configured host; update `src/app/core/api-config.ts` if environments differ.
4. Ensure administrator accounts and backend role authorization are enabled before granting access. Client-side route checks complement but do not replace backend authorization.

## Architecture and order flow

The app is a standalone Angular SPA: route guards protect the admin shell, an HTTP interceptor adds the JWT and retries a `401` once after refresh, and `AdminApiService` centralizes typed calls to the existing backend. No backend or database changes are made here.

The admin order workflow mirrors Flutter: fetch the admin order list, open `/api/v1/admin/orders/{id}` for the full order, items, delivery address and status history, then advance only to the next supported status through `/status`. Order payment recording posts the entered amount to the existing order `/payments` route. Retailer payment collection uses the existing retailer-specific admin payment endpoint. Backend authorization remains authoritative.
