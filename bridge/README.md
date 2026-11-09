# SafeSight WhatsApp Bridge

Local Node.js bridge using `whatsapp-web.js` connecting your own WhatsApp account via QR pairing.

## 4 Commands to Run

```bash
# 1. Enter bridge directory
cd bridge

# 2. Install dependencies
npm install

# 3. Start bridge server on http://127.0.0.1:3333
node index.js

# 4. Pair via QR code
# Scan the printed terminal QR or click the "Bridge: Pair QR" button in the SafeSight dashboard.
```

## Known Limitations
WhatsApp does not officially allow bots or unofficial clients on personal accounts, and there is a non-zero risk of the number being temporarily restricted. For a hackathon demo with a handful of test messages this is acceptable. Use responsibly.

