# Booking Site - Local Prototype

## Requirements
- Node.js 18 or later
- No npm packages required

## Run
1. Extract this folder.
2. Open a terminal in this folder.
3. Run: `npm start`
4. Open: http://localhost:3000
5. Admin page: http://localhost:3000/admin

## Demo admin account
- Username: `admin`
- Password: `1234`

## Included in this prototype
- Customer booking form (all 5 fields required)
- Email validation
- Japanese phone number validation
- Weekly calendar, 30-minute slots, 09:00-18:00
- Previous / Next week navigation
- O = available, X = unavailable
- Admin can block and unblock slots
- Unblocking a customer booking marks that booking as CANCELLED
- Customer information and booking history are stored locally in `data/db.json`

## Default business days
Monday-Friday. To change this, edit `BUSINESS_DAYS` in `server.js`.
To change opening hours or slot length, edit `OPEN_TIME`, `CLOSE_TIME`, and `SLOT_MINUTES` in `server.js`.

## Important limitations
This is a local prototype. Data is stored in a local JSON file, not Google Sheets.
Email reminders are not sent in this version. Google Sheets and Gmail integration can be added after the local flow is confirmed.
The admin login is demo-only and must be replaced with stronger authentication before public deployment.
