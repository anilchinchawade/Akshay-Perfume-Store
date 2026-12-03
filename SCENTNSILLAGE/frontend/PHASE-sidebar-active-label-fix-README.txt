SCENTNSILLAGE – Admin Sidebar Active Label Visibility Fix

Baseline: user-uploaded source ZIP through Light/Dark Theme.

Files in this patch (replace only these two files):
1. frontend/src/features/admin/components/AdminLayout.tsx
2. frontend/src/styles/globals.css

What changed:
- Adds a dedicated admin-sidebar-link class to every AdminLayout navigation item.
- Forces a high-contrast white label and icon on the active item in both themes.
- Uses a warm charcoal active background in light theme and a contrasting warm brown background in dark theme.
- Improves hover and keyboard-focus visibility for active and inactive items.
- Applies to every admin sidebar option, not only Orders.

Installation (Windows PowerShell):
1. Stop the frontend dev server.
2. Back up the two existing files.
3. Extract this ZIP.
4. Copy the included SCENTNSILLAGE folder contents into your project root, preserving paths and replacing the two files above.
5. Run:
   cd "D:\Anil\Perfume Store Project for Akshay\SCENTNSILLAGE\frontend"
   npm run build
6. Restart the frontend and test Orders, Products, Returns, Reviews and other admin links in both light and dark themes.

No backend changes, dependencies, environment variables or database migration are required.

Validation note: Source patch was generated against the uploaded archive and ZIP integrity was checked. A full Vite build and browser visual test were not run in this environment; please run npm run build locally.
