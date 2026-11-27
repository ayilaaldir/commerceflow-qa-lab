import { useState, useEffect } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  Plus,
  Headphones,
  Layers,
  Coffee,
  LayoutGrid,
  ShoppingBag,
} from "lucide-react";
import {
  api,
  useAction,
  useLoad,
  type Product,
  type Cart,
  type Catalog,
  rupiah,
} from "./client";
import { Notice, Loading, Trail, Stock, useStore } from "./common";
const icons = [LayoutGrid, Headphones, Layers, Coffee];
export function Add({
  product,
  compact = false,
}: {
  product: Product;
  compact?: boolean;
}) {
  const { user, setCart } = useStore(),
    navigate = useNavigate(),
    location = useLocation(),
    action = useAction();
  const [added, setAdded] = useState(false);
  async function add() {
    if (!user) {
      navigate("/login", {
        state: { next: location.pathname + location.search },
      });
      return;
    }
    await action.run(async () => {
      setCart(
        await api<Cart>("/cart/items", "POST", {
          productId: product.id,
          quantity: 1,
        }),
      );
      setAdded(true);
    });
  }
  return (
    <div className={compact ? "quick" : "add"}>
      <button
        className={compact ? "quick-btn" : "button primary"}
        onClick={add}
        aria-label={"Add " + product.name + " to cart"}
        disabled={!product.stock || action.busy}
      >
        {compact ? (
          <Plus size={19} />
        ) : (
          <>
            <ShoppingBag size={17} />
            Add {product.name} to cart
          </>
        )}
      </button>
      {added && (
        <span className="added" role="status">
          Added to cart
        </span>
      )}
      <Notice error={action.error} />
    </div>
  );
}
function Card({ p, heading: Heading }: { p: Product; heading: "h2" | "h3" }) {
  return (
    <article className="card">
      <Link
        className="photo"
        to={"/products/" + p.id}
        aria-label={"View " + p.name}
      >
        <img src={"/art/" + p.art + ".svg"} alt={p.name} loading="lazy" />
      </Link>
      <div className="card-info">
        <div className="meta">
          <span>{p.category}</span>
          <Stock stock={p.stock} />
        </div>
        <Heading className="product-name">
          <Link to={"/products/" + p.id}>{p.name}</Link>
        </Heading>
        <div className="card-bottom">
          <strong>{rupiah(p.price)}</strong>
          <Add product={p} compact />
        </div>
      </div>
    </article>
  );
}
export function CatalogPage({ home = false }: { home?: boolean }) {
  const [params, setParams] = useSearchParams(),
    navigate = useNavigate();
  const [filters, showFilters] = useState(false);
  const min = params.get("minPrice") ?? "",
    max = params.get("maxPrice") ?? "";
  const [minDraft, setMin] = useState(min),
    [maxDraft, setMax] = useState(max);
  useEffect(() => {
    setMin(min);
    setMax(max);
  }, [min, max]);
  const categories = useLoad<{ id: number; name: string }[]>("/categories");
  const query = params.toString();
  const { data, error, retry } = useLoad<Catalog>("/products?" + query);
  const change = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.delete("page");
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  };
  const category = params.get("categoryId") || "";
  const cards = data?.items;
  return (
    <>
      {home && (
        <section className="hero">
          <div className="hero-copy">
            <span className="hero-category">Workspace collection</span>
            <h1>
              Everyday tools.
              <br />
              Better workdays.
            </h1>
            <p>
              Explore electronics and essentials for a workspace that works for
              you.
            </p>
            <Link to="/shop?categoryId=1" className="button hero-button">
              Shop electronics
            </Link>
          </div>
        </section>
      )}
      <section aria-labelledby="catalog-title" className="catalog">
        <div className="section-heading">
          <div>
            {home ? (
              <h2 id="catalog-title">Shop the catalog</h2>
            ) : (
              <h1 id="catalog-title">Shop the catalog</h1>
            )}
            <p aria-live="polite">
              {data
                ? data.pagination.total +
                  " products" +
                  (params.get("q") ? " matching “" + params.get("q") + "”" : "")
                : "Browse the collection"}
            </p>
          </div>
          <label className="sort">
            Sort by{" "}
            <select
              aria-label="Sort products"
              value={params.get("sort") || "featured"}
              onChange={(e) => change("sort", e.target.value)}
            >
              <option value="featured">Featured</option>
              <option value="price-asc">Price: low to high</option>
              <option value="price-desc">Price: high to low</option>
            </select>
          </label>
        </div>
        <div className="catalog-tools">
          <div className="chips" aria-label="Product categories">
            {[{ id: 0, name: "All products" }, ...(categories.data || [])].map(
              (c) => {
                const Icon = icons[c.id] ?? Layers;
                return (
                  <button
                    key={c.id}
                    aria-pressed={category === (c.id ? String(c.id) : "")}
                    onClick={() =>
                      change("categoryId", c.id ? String(c.id) : "")
                    }
                  >
                    <Icon size={16} />
                    {c.name}
                  </button>
                );
              },
            )}
          </div>
          <button
            className="filter"
            aria-expanded={filters}
            onClick={() => showFilters(!filters)}
          >
            <SlidersHorizontal size={16} />
            Price filters{min || max ? " •" : ""}
          </button>
        </div>
        {filters && (
          <form
            className="filter-form"
            onSubmit={(e) => {
              e.preventDefault();
              const n = new URLSearchParams(params);
              n.delete("page");
              for (const [k, v] of [
                ["minPrice", minDraft],
                ["maxPrice", maxDraft],
              ]) {
                if (v) n.set(k, v);
                else n.delete(k);
              }
              setParams(n);
            }}
          >
            <label>
              Minimum price (Rp)
              <input
                type="number"
                min="0"
                max={maxDraft || undefined}
                value={minDraft}
                onChange={(e) => setMin(e.target.value)}
              />
            </label>
            <label>
              Maximum price (Rp)
              <input
                type="number"
                min={minDraft || 0}
                value={maxDraft}
                onChange={(e) => setMax(e.target.value)}
              />
            </label>
            <button className="button secondary">Apply filters</button>
          </form>
        )}
        <Notice error={categories.error} retry={categories.retry} />
        <Notice error={error} retry={retry} />
        {!data && !error && <Loading />}
        {cards && cards.length > 0 && (
          <div className="products">
            {cards.map((p) => (
              <Card key={p.id} p={p} heading={home ? "h3" : "h2"} />
            ))}
          </div>
        )}
        {cards?.length === 0 && (
          <div className="empty">
            {home ? <h3>No products found</h3> : <h2>No products found</h2>}
            <button
              className="button secondary"
              onClick={() => navigate("/shop")}
            >
              Clear search and filters
            </button>
          </div>
        )}
        {data && data.pagination.pages > 1 && (
          <nav className="pager" aria-label="Catalog pages">
            <button
              aria-label="Previous page"
              disabled={data.pagination.page <= 1}
              onClick={() => change("page", String(data.pagination.page - 1))}
            >
              <ChevronLeft size={18} />
            </button>
            Page {data.pagination.page} of {data.pagination.pages}
            <button
              aria-label="Next page"
              disabled={data.pagination.page >= data.pagination.pages}
              onClick={() => change("page", String(data.pagination.page + 1))}
            >
              <ChevronRight size={18} />
            </button>
          </nav>
        )}
      </section>
    </>
  );
}
export function Detail() {
  const { id } = useParams(),
    { data: p, error, retry } = useLoad<Product>("/products/" + id);
  if (!p)
    return error ? (
      <Notice error={error} retry={retry} />
    ) : (
      <Loading name="product details" />
    );
  return (
    <>
      <Trail current={p.name} />
      <section className="detail">
        <img src={"/art/" + p.art + ".svg"} alt={p.name} />
        <div>
          <span className="eyebrow">{p.category}</span>
          <h1>{p.name}</h1>
          <Stock stock={p.stock} />
          <p>{p.description}</p>
          <strong className="price">{rupiah(p.price)}</strong>
          <p>{p.stock} available · Limit 10 per product</p>
          <Add key={p.id} product={p} />
          <Link className="text inline" to="/cart">
            View cart
          </Link>
        </div>
      </section>
    </>
  );
}
