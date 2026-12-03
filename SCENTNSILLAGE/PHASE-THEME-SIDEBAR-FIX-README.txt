SCENTNSILLAGE – Light Theme Admin Sidebar Visibility Fix

SOURCE BASELINE
Created from the uploaded project archive:
SCENTNSILLAGE-code till-light-dark-theme(1).zip

ISSUE
In the light theme, the selected admin sidebar item's label could inherit a dark text
colour even though its selected background is dark. This made the active label difficult
to read.

CHANGES
1. AdminLayout.tsx now assigns explicit classes to active and inactive sidebar links.
2. globals.css adds scoped active/inactive/hover rules for admin sidebar links.
3. The selected label and icon use white in both themes against the existing dark active
   background. Inactive links retain readable theme-aware text colours.
4. No backend files, dependencies, environment variables, or database changes.

INSTALLATION (Windows PowerShell)
1. Stop the frontend development server.
2. Back up the existing project.
3. Extract this ZIP.
4. Copy the included frontend folder into:
   D:\Anil\Perfume Store Project for Akshay\SCENTNSILLAGE\
5. Merge folders and replace the two listed files only:
   - frontend/src/features/admin/components/AdminLayout.tsx
   - frontend/src/styles/globals.css
6. Do not replace .env or package files.

BUILD
cd "D:\Anil\Perfume Store Project for Akshay\SCENTNSILLAGE\frontend"
npm run build

TEST
1. Open the application in light theme.
2. Open Admin and select Orders.
3. Verify the Orders label and icon are clearly white on the dark selected background.
4. Repeat for Overview, Products, Collections, Returns & Exchanges, UPI Payments,
   Customers, Reviews, Review reports, and Review analytics.
5. Check inactive and hovered links.
6. Switch to dark theme and repeat the checks.
7. Confirm the storefront and existing theme toggle still work.

VALIDATION
The patch is based on the uploaded source. A full Vite build and browser visual test
must be run in the user's local project.
