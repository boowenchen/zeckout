import { createRoot, type Root } from 'react-dom/client';
import type { CheckoutVerificationResult, OrderMode, ZeckoutPaymentReceipt } from '@zeckout/sdk';
import { CheckoutWidget } from '../components/CheckoutWidget.js';
import type { TamperScenario } from '../data/catalog.js';
import widgetCss from '../styles/widget.css?inline';

const VALID_MODES = new Set<OrderMode>(['PayerEnforceable', 'ProofOnly', 'OpenerTrusted']);
const VALID_TAMPERS = new Set<TamperScenario>([
  'honest',
  'tamper-uivk',
  'tamper-commitment',
  'tamper-mask',
  'multi-receiver-ua',
  'stale-relay',
]);

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'zeckout-checkout': React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          'product-id'?: string;
          mode?: OrderMode;
          tamper?: TamperScenario;
        },
        HTMLElement
      >;
    }
  }
}

/**
 * Autonomous Custom Element `<zeckout-checkout>` (SPEC §4 & modern-web-guidance: custom-elements).
 * Encapsulates styles inside Shadow DOM, reflects observed attributes <-> properties,
 * and exposes runtime verification state via ElementInternals CustomStateSet (`:state(verified)`, `:state(locked)`).
 */
export class ZeckoutCheckoutElement extends HTMLElement {
  static observedAttributes = [
    'product-id',
    'mode',
    'tamper',
    'data-chain-id',
    'data-contract',
    'data-zcash-network',
  ] as const;

  #internals: ElementInternals | null = null;
  #shadow: ShadowRoot;
  #mountNode: HTMLDivElement;
  #root: Root | null = null;
  #productId = 'bep20-quota';
  #mode: OrderMode | undefined = undefined;
  #tamper: TamperScenario = 'honest';

  constructor() {
    super();
    if (typeof this.attachInternals === 'function') {
      try {
        this.#internals = this.attachInternals();
      } catch {
        this.#internals = null;
      }
    }
    this.#shadow = this.attachShadow({ mode: 'open' });
    const styleEl = document.createElement('style');
    styleEl.textContent = widgetCss;
    this.#mountNode = document.createElement('div');
    this.#shadow.append(styleEl, this.#mountNode);
  }

  get productId(): string {
    return this.#productId;
  }

  set productId(value: string) {
    if (this.#productId === value) return;
    this.#productId = value;
    if (this.getAttribute('product-id') !== value) {
      this.setAttribute('product-id', value);
    }
    this.#render();
  }

  get mode(): OrderMode | undefined {
    return this.#mode;
  }

  set mode(value: OrderMode | undefined) {
    if (this.#mode === value) return;
    this.#mode = value;
    if (value) {
      if (this.getAttribute('mode') !== value) this.setAttribute('mode', value);
    } else {
      this.removeAttribute('mode');
    }
    this.#render();
  }

  get tamper(): TamperScenario {
    return this.#tamper;
  }

  set tamper(value: TamperScenario) {
    if (this.#tamper === value) return;
    this.#tamper = value;
    if (this.getAttribute('tamper') !== value) {
      this.setAttribute('tamper', value);
    }
    this.#render();
  }

  connectedCallback(): void {
    this.#syncFromAttributes();
    if (!this.#root) {
      this.#root = createRoot(this.#mountNode);
    }
    this.#render();
  }

  disconnectedCallback(): void {
    const root = this.#root;
    this.#root = null;
    if (root) {
      queueMicrotask(() => {
        root.unmount();
      });
    }
  }

  attributeChangedCallback(name: string, oldVal: string | null, newVal: string | null): void {
    if (oldVal === newVal) return;
    if (name === 'product-id') {
      this.#productId = newVal || 'bep20-quota';
    } else if (name === 'mode') {
      this.#mode = newVal && VALID_MODES.has(newVal as OrderMode) ? (newVal as OrderMode) : undefined;
    } else if (name === 'tamper') {
      this.#tamper =
        newVal && VALID_TAMPERS.has(newVal as TamperScenario)
          ? (newVal as TamperScenario)
          : 'honest';
    }
    this.#render();
  }

  #syncFromAttributes(): void {
    const attrProduct = this.getAttribute('product-id');
    if (attrProduct) this.#productId = attrProduct;
    const attrMode = this.getAttribute('mode');
    if (attrMode && VALID_MODES.has(attrMode as OrderMode)) {
      this.#mode = attrMode as OrderMode;
    }
    const attrTamper = this.getAttribute('tamper');
    if (attrTamper && VALID_TAMPERS.has(attrTamper as TamperScenario)) {
      this.#tamper = attrTamper as TamperScenario;
    }
  }

  #setCustomStates(verified: boolean, tampered: boolean): void {
    const states = this.#internals?.states;
    if (!states) return;
    if (verified) {
      states.add('verified');
      states.delete('locked');
    } else {
      states.add('locked');
      states.delete('verified');
    }
    if (tampered) {
      states.add('tampered');
    } else {
      states.delete('tampered');
    }
  }

  #render(): void {
    if (!this.#root) return;
    const handleVerification = (result: CheckoutVerificationResult, activeTamper: TamperScenario) => {
      this.#setCustomStates(result.payEnabled, activeTamper !== 'honest');
      this.dispatchEvent(
        new CustomEvent(result.payEnabled ? 'zeckout:verified' : 'zeckout:locked', {
          bubbles: true,
          composed: true,
          detail: { result, tamper: activeTamper },
        }),
      );
    };

    const handlePaid = (receipt: ZeckoutPaymentReceipt, rpcPayload: Record<string, unknown>) => {
      this.#internals?.states?.add('settled');
      this.dispatchEvent(
        new CustomEvent('zeckout:paid', {
          bubbles: true,
          composed: true,
          detail: { receipt, rpcPayload },
        }),
      );
    };

    this.#root.render(
      <CheckoutWidget
        productId={this.#productId}
        initialMode={this.#mode}
        initialTamper={this.#tamper}
        onVerificationChange={handleVerification}
        onPaid={handlePaid}
      />,
    );
  }
}

export function registerZeckoutCheckoutElement(): void {
  if (typeof customElements !== 'undefined' && !customElements.get('zeckout-checkout')) {
    customElements.define('zeckout-checkout', ZeckoutCheckoutElement);
  }
}
