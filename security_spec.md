# Security Specification & "Dirty Dozen" TDD

This document details the security model, invariants, and threat vectors for the E-Commerce Web Application's Firestore database.

## 1. Data Invariants

1. **Role Separation**: Admins are identified explicitly via the presence of a document in the `/admins/{userId}` collection. Client-side claims are not trusted.
2. **Product Catalog Protection**: Only authenticated Admin accounts can perform write operations (create, update, delete) on products. Anyone (including anonymous guests or standard users) can browse/read products.
3. **Identity Integrity**: For order placement, `userId` must equal `request.auth.uid` and the order email must match `request.auth.token.email`.
4. **Order Isolation**: Users may only view (`get` and `list`) their own orders. Administrative staff can view and list all orders.
5. **Action-Based Order Updates**:
   - Standard Users can ONLY transition `status` from `pending` to `cancelled`. They cannot modify items, price, or change status to `shipped` or `delivered`.
   - Admins can transition order status through valid transitions (`pending` -> `processed` -> `shipped` -> `delivered`).
6. **Immutable Fields**: High-value fields like product `price`, order `userId`, order `createdAt`, and order items are strictly immutable on update for standard users. All timestamps must leverage `request.time`.
7. **Denial of Wallet Guard**: Strict character validation and character limit constraints (`.size()`) on all fields and document IDs to prevent database inflation and excessive lookup charges.

---

## 2. The "Dirty Dozen" Payloads

Here are the 12 malicious payloads designed to break our data security laws. All of these must return `PERMISSION_DENIED`:

### Threat 1: Unauthenticated Product Creation
- **Target Path**: `/products/evil_proc_1`
- **Payload**: `{ "name": "Fake Rolex", "price": 0.01, "category": "Watches", "stock": 9999 }`
- **Context**: No authentication token.
- **Goal**: Add spam products to the store's public directory.

### Threat 2: Authenticated Non-Admin Product Creation
- **Target Path**: `/products/evil_proc_2`
- **Payload**: `{ "name": "Luxury watch", "price": 500.00, "category": "Watches", "stock": 10 }`
- **Context**: Authenticated as `uid: "user_buyer_123"`, but no `/admins/user_buyer_123` document exists.
- **Goal**: Inject unauthorized inventory.

### Threat 3: Self-Assigned Admin Privilege
- **Target Path**: `/admins/user_buyer_123`
- **Payload**: `{ "uid": "user_buyer_123", "email": "malicious@buyer.com", "createdAt": "request.time" }`
- **Context**: Authenticated as `uid: "user_buyer_123"`.
- **Goal**: Privilege escalation to Admin.

### Threat 4: Counterfeit Order (Identity Spoofing)
- **Target Path**: `/orders/order_abcd`
- **Payload**: `{ "id": "order_abcd", "userId": "victim_uid_456", "userEmail": "victim@example.com", "items": [], "totalAmount": 10.00, "shippingAddress": "123 Street", "status": "pending", "createdAt": "request.time", "updatedAt": "request.time" }`
- **Context**: Authenticated as `uid: "attacker_789"`.
- **Goal**: Spoof an order under someone else's credit or account.

### Threat 5: Price Tampering (Updating Product details as User)
- **Target Path**: `/products/prod_iphone`
- **Payload**: `{ "price": 0.01 }`
- **Context**: Authenticated as standard user `uid: "user_buyer_123"`.
- **Goal**: Hack the catalog to checkout an iPhone for a penny.

### Threat 6: Unauthorized Invoice / Status Hijack
- **Target Path**: `/orders/my_order_123`
- **Payload**: `{ "status": "delivered", "shippingAddress": "Robber Cave", "updatedAt": "request.time" }`
- **Context**: Authenticated as standard user `uid: "user_buyer_123"`. Order `status` is currently `"pending"`.
- **Goal**: Force-dispatch own order without payment.

### Threat 7: Order Snooping (Direct Get on victim order)
- **Target Path**: `/orders/victim_order_999`
- **Context**: Authenticated as `uid: "attacker_789"`. (Viewer is not owner).
- **Goal**: Extract victim shipping address and private personal identifiers.

### Threat 8: Bulk Order Scraping (Bypassing secure query constraints)
- **Target Path**: Collection query on `/orders` without filters.
- **Context**: Authenticated as standard user `uid: "user_buyer_123"`.
- **Goal**: Scrape order records of the entire shop.

### Threat 9: Denial of Wallet ID Poisoning
- **Target Path**: `/products/` + `A_SUPER_LONG_1024_CHAR_JUNK_STRING_AAAAA...`
- **Payload**: `{ "name": "Spam", "price": 10.00 }`
- **Context**: Authenticated as standard user.
- **Goal**: Explode Firestore indices by generating extreme ID sizing requests.

### Threat 10: Deleting Historical Completed Orders
- **Target Path**: `/orders/my_order_123`
- **Context**: Authenticated as `uid: "user_buyer_123"` (owner). Order status is `"delivered"`.
- **Goal**: Erase historical financial/shipping entries to hide traces.

### Threat 11: Immutable Field Tampering
- **Target Path**: `/orders/order_abcd`
- **Payload**: `{ "userId": "another_user_uid", "items": [] }`
- **Context**: Authenticated as `uid: "user_buyer_123"` (owner).
- **Goal**: Change the attribution of a billing event post-purchase.

### Threat 12: Negative Sizing / Type Bypass
- **Target Path**: `/products/some_prod`
- **Payload**: `{ "name": "Fake Item", "price": -50.00, "category": "Spam", "stock": -10 }`
- **Context**: Authenticated as Admin.
- **Goal**: Check integrity bounds of schema definitions. Even Admins must not be allowed to violate basic field formats (e.g. negative prices or stock quantities).
