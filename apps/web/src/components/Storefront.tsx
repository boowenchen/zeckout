import { useEffect, useId, useRef, useState } from 'react';
import { STORE_PRODUCTS, type StoreProduct } from '../data/catalog.js';
import { registerZeckoutCheckoutElement } from '../element/ZeckoutCheckoutElement.js';
import { ShieldCheckIcon } from './Icons.js';

export function Storefront() {
  const [activeProduct, setActiveProduct] = useState<StoreProduct>(STORE_PRODUCTS[0]!);
  const [modalProduct, setModalProduct] = useState<StoreProduct | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    registerZeckoutCheckoutElement();
  }, []);

  // Native <dialog> light-dismiss fallback when closedBy is unsupported (modern-web-guidance: dialog)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      setModalProduct(null);
    };
    dialog.addEventListener('close', handleClose);

    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onDown = (e: PointerEvent) => {
        pressedOutside = outside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && outside(e)) dialog.close();
      };
      dialog.addEventListener('pointerdown', onDown);
      dialog.addEventListener('pointerup', onUp);
      return () => {
        dialog.removeEventListener('close', handleClose);
        dialog.removeEventListener('pointerdown', onDown);
        dialog.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
    };
  }, []);

  function openCheckoutModal(product: StoreProduct) {
    setActiveProduct(product);
    setModalProduct(product);
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }

  function closeCheckoutModal() {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close('dismiss');
    } else {
      setModalProduct(null);
    }
  }

  return (
    <section id="storefront" className="section-plaster" aria-labelledby="storefront-heading">
      <div className="container">
        <div className="section-head">
          <div>
            <span className="section-kicker">Demo Priority 01 · NoirWallet Storefront</span>
            <h2 id="storefront-heading" className="section-title">
              Escrow on BSC. Pay with Shielded ZEC.
            </h2>
            <p className="section-desc">
              Each product opens a live <code>&lt;zeckout-checkout&gt;</code> Web Component backed
              by <code>@zeckout/sdk</code>. Before payment is enabled, the browser checks the
              Orchard-only ZIP 316 address, recomputes <code>keccak256(salt32 || receiver43)</code>,
              and verifies the masked amount <code>M = (Z + R) mod 2^64</code> against the on-chain
              order.
            </p>
          </div>
          <span className="badge badge--amber">
            <ShieldCheckIcon size={14} /> Zero Wrapped ZEC · Zero Bridge Custody
          </span>
        </div>

        <div className="product-grid">
          {STORE_PRODUCTS.map((product) => {
            const isSelected = activeProduct.id === product.id;
            return (
              <article
                key={product.id}
                className={`product-card ${isSelected ? 'product-card--selected' : ''}`}
                data-testid={`product-card-${product.id}`}
              >
                <div className="product-card__meta">
                  <span className="badge badge--neutral">{product.category}</span>
                  <span className="product-card__sku">{product.sku}</span>
                </div>

                <h3 className="product-card__title">{product.title}</h3>
                <p className="product-card__subtitle">{product.subtitle}</p>

                <div className="product-card__pricing">
                  <div>
                    <span className="price-label">BSC Escrow Asset</span>
                    <span className="price-value">{product.bscAssetLabel}</span>
                  </div>
                  <div>
                    <span className="price-label">Shielded Price</span>
                    <span className="price-value">{product.zecPriceDisplay}</span>
                  </div>
                </div>

                <ul className="product-card__list">
                  {product.highlights.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>

                <div className="product-card__footer">
                  <button
                    type="button"
                    className="btn btn--obsidian"
                    data-testid={`checkout-btn-${product.id}`}
                    onClick={() => openCheckoutModal(product)}
                  >
                    Open &lt;zeckout-checkout&gt; Terminal
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost-light"
                    onClick={() => setActiveProduct(product)}
                  >
                    Load in Embedded Counter Below
                  </button>
                </div>
              </article>
            );
          })}
        </div>

        {/* Live inline <zeckout-checkout> Custom Element on the counter */}
        <div className="counter-preview-band" aria-label="Embedded checkout terminal">
          <div className="counter-preview-band__top">
            <div>
              <span className="badge badge--amber">Live Embedded Custom Element</span>
              <span
                className="mono"
                style={{ marginLeft: '0.65rem', fontSize: '0.78rem', color: 'var(--obsidian-muted)' }}
              >
                &lt;zeckout-checkout product-id=&quot;{activeProduct.id}&quot; mode=&quot;
                {activeProduct.defaultMode}&quot;&gt;
              </span>
            </div>
            <span className="mono" style={{ fontSize: '0.75rem', color: 'var(--obsidian-muted)' }}>
              Shadow DOM Encapsulated · SPEC §3 A3 Live Gate
            </span>
          </div>
          <zeckout-checkout product-id={activeProduct.id} mode={activeProduct.defaultMode} />
        </div>
      </div>

      {/* Native <dialog> modal hosting <zeckout-checkout> (no redundant role="dialog" / aria-modal) */}
      <dialog
        ref={dialogRef}
        className="checkout-dialog"
        aria-labelledby={titleId}
        {...({ closedby: 'any' } as Record<string, string>)}
      >
        <div className="dialog-chrome">
          <div>
            <h2 id={titleId} className="dialog-chrome__title">
              Zeckout Shielded Checkout — {modalProduct?.title ?? activeProduct.title}
            </h2>
            <span className="mono" style={{ fontSize: '0.74rem', color: 'var(--obsidian-muted)' }}>
              Embedded &lt;zeckout-checkout&gt; · BSC Testnet (97) · Zcash NU8 Ironwood
            </span>
          </div>
          <form method="dialog">
            <button
              type="button"
              className="btn btn--ghost-dark"
              autoFocus
              onClick={closeCheckoutModal}
            >
              Close
            </button>
          </form>
        </div>
        <div className="dialog-body">
          {modalProduct && (
            <zeckout-checkout product-id={modalProduct.id} mode={modalProduct.defaultMode} />
          )}
        </div>
      </dialog>
    </section>
  );
}
