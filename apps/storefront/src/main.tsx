import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { Search, UserRound, ShoppingBag, Package, LogOut } from "lucide-react";
import {
  api,
  ApiError,
  message,
  useAction,
  type Account,
  type Cart,
} from "./client";
import { Store, Loading, Notice, useStore } from "./common";
import { CatalogPage, Detail } from "./catalog";
import {
  Auth,
  CartPage,
  CheckoutPage,
  OrderDetail,
  OrderList,
} from "./shopping";
import { Admin } from "./admin";
import "./styles.css";

function Guard({
  role,
  children,
}: {
  role?: Account["role"];
  children: ReactNode;
}) {
  const { user } = useStore(),
    loc = useLocation();
  if (!user)
    return (
      <Navigate
        to="/login"
        replace
        state={{ next: loc.pathname + loc.search }}
      />
    );
  if (role && user.role !== role)
    return (
      <section className="panel">
        <h1>
          {role === "admin"
            ? "Administrator access required"
            : "Checkout requires a customer account"}
        </h1>
        <Link to="/">Return to store</Link>
      </section>
    );
  return children;
}
function Header() {
  const { user, setUser, cart } = useStore(),
    nav = useNavigate(),
    loc = useLocation(),
    action = useAction();
  const [q, setQ] = useState("");
  useEffect(() => {
    setQ(new URLSearchParams(loc.search).get("q") || "");
  }, [loc.search, loc.pathname]);
  return (
    <>
      <aside aria-label="Store information" className="service-bar">
        <div className="frame">
          <span>
            <Package size={15} />
            Free shipping on orders from Rp500.000 after discounts
          </span>
          <span>
            Indonesia <b>·</b> IDR
          </span>
        </div>
      </aside>
      <header>
        <div className="frame header-row">
          <Link className="brand" aria-label="CommerceFlow Store home" to="/">
            <img src="/mark.svg" alt="" />
            CommerceFlow <span>Store</span>
          </Link>
          <nav className="primary-nav" aria-label="Main">
            <NavLink
              className={loc.pathname === "/" ? "active" : undefined}
              to="/shop"
            >
              Shop
            </NavLink>
            <NavLink to="/orders">Orders</NavLink>
            {user?.role === "admin" && <NavLink to="/admin">Admin</NavLink>}
          </nav>
          <form
            className="search"
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              nav(
                q.trim() ? "/shop?q=" + encodeURIComponent(q.trim()) : "/shop",
              );
            }}
          >
            <button aria-label="Search catalog">
              <Search size={18} />
            </button>
            <input
              aria-label="Search products"
              placeholder="Search products…"
              maxLength={100}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </form>
          <div className="header-actions">
            {user ? (
              <button
                title={"Sign out " + user.email}
                aria-label="Sign out"
                disabled={action.busy}
                onClick={() =>
                  action.run(async () => {
                    await api("/auth/logout", "POST");
                    sessionStorage.removeItem("cf-attempt-" + user.id);
                    setUser(null);
                    nav("/");
                  })
                }
              >
                <LogOut size={19} />
                <span>Sign out</span>
              </button>
            ) : (
              <Link to="/login" aria-label="Sign in">
                <UserRound size={19} />
                <span>Sign in</span>
              </Link>
            )}
            <Link
              to="/cart"
              aria-label={
                "Cart, " +
                (cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0) +
                " items"
              }
            >
              <ShoppingBag size={20} />
              <span>Cart, </span>{" "}
              <b>{cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0}</b>
            </Link>
          </div>
        </div>
      </header>
      <Notice error={action.error} />
    </>
  );
}
function App() {
  const loc = useLocation(),
    [user, changeUser] = useState<Account | null>(null),
    [ready, setReady] = useState(false),
    [initError, setInitError] = useState(""),
    [authRevision, refreshAuth] = useState(0);
  const [cart, writeCart] = useState<Cart>(),
    [cartError, setCartError] = useState(""),
    [revision, refreshCart] = useState(0);
  const generation = useRef(0);
  const setUser = useCallback((u: Account | null) => {
    generation.current++;
    writeCart(undefined);
    setCartError("");
    changeUser(u);
  }, []);
  const setCart = (c: Cart) => {
    generation.current++;
    setCartError("");
    writeCart(c);
  };
  useEffect(() => {
    let active = true;
    setInitError("");
    api<Account>("/auth/me")
      .then((u) => {
        if (active) setUser(u);
      })
      .catch((e) => {
        if (active && !(e instanceof ApiError && e.status === 401))
          setInitError(message(e));
      })
      .finally(() => {
        if (active) setReady(true);
      });
    const expired = () => setUser(null);
    window.addEventListener("cf-session-expired", expired);
    return () => {
      active = false;
      window.removeEventListener("cf-session-expired", expired);
    };
  }, [authRevision, setUser]);
  useEffect(() => {
    const current = ++generation.current;
    if (user)
      api<Cart>("/cart")
        .then((c) => {
          if (current === generation.current) {
            writeCart(c);
            setCartError("");
          }
        })
        .catch((e) => {
          if (current === generation.current) setCartError(message(e));
        });
    return () => {
      generation.current++;
    };
  }, [user, revision]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [loc.pathname]);
  return (
    <Store.Provider
      value={{
        user,
        setUser,
        cart,
        setCart,
        cartError,
        reloadCart: () => refreshCart((v) => v + 1),
      }}
    >
      <a href="#content" className="skip">
        Skip to content
      </a>
      <Header />
      <main className="frame" id="content">
        {initError ? (
          <Notice error={initError} retry={() => refreshAuth((n) => n + 1)} />
        ) : !ready ? (
          <Loading name="store" />
        ) : (
          <Routes>
            <Route path="/" element={<CatalogPage home />} />
            <Route path="/shop" element={<CatalogPage />} />
            <Route path="/products/:id" element={<Detail />} />
            <Route path="/login" element={<Auth key="login" />} />
            <Route
              path="/register"
              element={<Auth key="register" register />}
            />
            <Route
              path="/cart"
              element={
                <Guard>
                  <CartPage />
                </Guard>
              }
            />
            <Route
              path="/checkout"
              element={
                <Guard role="customer">
                  <CheckoutPage />
                </Guard>
              }
            />
            <Route
              path="/orders"
              element={
                <Guard>
                  <OrderList />
                </Guard>
              }
            />
            <Route
              path="/orders/:id"
              element={
                <Guard>
                  <OrderDetail />
                </Guard>
              }
            />
            <Route
              path="/admin"
              element={
                <Guard role="admin">
                  <Admin />
                </Guard>
              }
            />
            <Route
              path="/admin/orders"
              element={
                <Guard role="admin">
                  <OrderList admin />
                </Guard>
              }
            />
            <Route
              path="*"
              element={
                <section className="empty">
                  <h1>Page not found</h1>
                  <Link to="/">Return to store</Link>
                </section>
              }
            />
          </Routes>
        )}
      </main>
      <footer>
        <div className="frame">
          <strong>CommerceFlow Store</strong>
          <span>
            Independent QA lab · Synthetic products and simulated payments
          </span>
        </div>
      </footer>
    </Store.Provider>
  );
}
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
