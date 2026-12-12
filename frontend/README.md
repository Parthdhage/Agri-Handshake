# Agri-Handshake frontend

React client for the local crop-trading prototype. See the [root setup instructions](../README.md) and [change explanation](../docs/CHANGES.md).

Use Node.js 22, run `npm ci` and `npm start` in this directory. Tests: `npm test -- --watchAll=false --runInBand`. Build: `npm run build`.

REACT_APP_API_URL can select another local API address; restart the development server after changing frontend/.env. LocalStorage roles control display only. Signed wallet sessions and the backend/contract enforce permissions.
