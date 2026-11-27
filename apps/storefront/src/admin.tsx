import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, useAction, useLoad, type Catalog, type Product } from "./client";
import { Loading, Notice, Stock, Trail } from "./common";
function InventoryRow({ p, refresh }: { p: Product; refresh: () => void }) {
  const [stock, setStock] = useState(String(p.stock)),
    a = useAction();
  useEffect(() => setStock(String(p.stock)), [p.stock]);
  return (
    <tr>
      <th scope="row">{p.name}</th>
      <td>
        <Stock stock={p.stock} />
      </td>
      <td>
        <form
          className="inventory-edit"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async () => {
              await api("/admin/products/" + p.id + "/stock", "PATCH", {
                stock: Number(stock),
              });
              refresh();
            });
          }}
        >
          <input
            aria-label={"Stock for " + p.name}
            type="number"
            min="0"
            max="100000"
            step="1"
            required
            value={stock}
            onChange={(e) => setStock(e.target.value)}
          />
          <button
            className="button secondary"
            disabled={a.busy || stock === String(p.stock)}
          >
            Save
          </button>
        </form>
        <Notice error={a.error} />
      </td>
    </tr>
  );
}
export function Admin() {
  const [page, setPage] = useState(1),
    { data, error, retry } = useLoad<Catalog>("/products?page=" + page);
  return (
    <>
      <Trail current="Administration" />
      <div className="section-heading">
        <h1>Inventory</h1>
        <Link className="button secondary" to="/admin/orders">
          Order records
        </Link>
      </div>
      <Notice error={error} retry={retry} />
      {!data && !error && <Loading name="inventory" />}
      {data && (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Availability</th>
                  <th>Stock quantity</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((p) => (
                  <InventoryRow key={p.id} p={p} refresh={retry} />
                ))}
              </tbody>
            </table>
          </div>
          <nav className="pager" aria-label="Inventory pages">
            <button disabled={page === 1} onClick={() => setPage(page - 1)}>
              Previous
            </button>
            {page} / {data.pagination.pages}
            <button
              disabled={page >= data.pagination.pages}
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
          </nav>
        </>
      )}
    </>
  );
}
