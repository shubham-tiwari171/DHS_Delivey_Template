# DHS Cloud Services — Server Delivery Portal (Native React UI + MERN Ready)

A clean, modular React + Vite frontend that replicates the full **DHS Server Delivery Report** UI & workflow (all 8 sections, multi-VM pages, signature canvas, watermark controls, PDF/PNG/CSV export, Sales share links, and mobile/iPad responsive layout).

## Quick Start (Frontend UI Only — No Backend Needed Yet)

```powershell
cd frontend
npm install
npm run dev
```

Open the URL shown in terminal (default: `http://localhost:5173`).

## Connect Backend Later (Node.js + Express + MongoDB)
1. Open `backend/.env.example`, copy to `backend/.env`, and add your `MONGO_URI` and `ADMIN_API_KEY`.
2. Run:
```powershell
cd backend
npm install
npm run dev
```
3. Swap `src/utils/storage.js` calls to `src/api/vmApi.js` whenever you are ready to store records in MongoDB.
