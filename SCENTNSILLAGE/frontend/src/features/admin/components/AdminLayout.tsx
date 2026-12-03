import { NavLink, Outlet, Link } from "react-router-dom";
import {
  LayoutDashboard,
  Package,
  ShoppingCart,
  Users,
  MessageSquare,
  Store,
  Layers,
  Wallet,
  RotateCcw,
  Flag,
  BarChart3,
  ClipboardList,
} from "lucide-react";
import { ThemeToggle } from "@/features/theme/components/ThemeToggle";

const links = [
  { to: "/admin", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/admin/products", label: "Products", icon: Package },
  { to: "/admin/collections", label: "Collections", icon: Layers },
  { to: "/admin/orders", label: "Orders", icon: ShoppingCart },
  { to: "/admin/returns", label: "Returns & Exchanges", icon: RotateCcw },
  { to: "/admin/upi-payments", label: "UPI Payments", icon: Wallet },
  { to: "/admin/customers", label: "Customers", icon: Users },
  { to: "/admin/reviews", label: "Reviews", icon: MessageSquare },
  { to: "/admin/review-reports", label: "Review reports", icon: Flag },
  { to: "/admin/review-analytics", label: "Review analytics", icon: BarChart3 },
  { to: "/admin/review-activity", label: "Review activity", icon: ClipboardList },
];

export function AdminLayout() {
  return (
    <div className="min-h-screen bg-[#f7f5f0] text-[#242321]">
      <header className="flex items-center justify-between border-b border-black/10 bg-white px-5 py-4 md:px-8">
        <Link to="/" className="font-serif text-xl tracking-wide">
          SCENTNSILLAGE{" "}
          <span className="ml-2 text-xs font-sans tracking-widest text-[#a17b45]">
            ADMIN
          </span>
        </Link>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link to="/" className="flex items-center gap-2 text-sm text-stone-600">
            <Store size={16} /> View store
          </Link>
        </div>
      </header>

      <div className="mx-auto grid max-w-[1500px] md:grid-cols-[230px_1fr]">
        <aside className="border-b border-black/10 bg-white p-4 md:min-h-[calc(100vh-65px)] md:border-b-0 md:border-r md:p-5">
          <p className="mb-4 px-3 text-[10px] font-semibold uppercase tracking-[.2em] text-stone-400">
            Management
          </p>
          <nav
            aria-label="Admin navigation"
            className="flex gap-2 overflow-x-auto md:flex-col"
          >
            {links.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `admin-sidebar-link flex shrink-0 items-center gap-3 rounded-lg px-3 py-3 text-sm transition ${
                    isActive
                      ? "admin-sidebar-link-active bg-[#242321]"
                      : "admin-sidebar-link-inactive text-stone-600 hover:bg-stone-100"
                  }`
                }
              >
                <Icon size={17} aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </aside>

        <main className="min-w-0 p-5 md:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
