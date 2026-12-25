/*
  Waitlist mode (Theme settings > Waitlist). Loaded only while it is on.

  - Catches every product form submit in the capture phase, before
    product-form.js or ff-name-letters.js, so nothing reaches the cart, and
    opens the waitlist popup for the chosen product, variant and quantity.
  - window.FurflapsWaitlist.open() lets other code (the Pick · Pair · Play builder)
    open it with a list of items and a pet's name.
  - The signup is Shopify's customer form, tagged "waitlist" plus one
    "waitlist: Product - Variant" tag per item. After the page reloads with
    #FfWaitlistForm, the popup reopens with the thank-you or error message.
*/
(() => {
  // Not window.FfWaitlist: the browser already exposes the dialog, whose id
  // is FfWaitlist, under that name.
  if (typeof window.FurflapsWaitlist?.open === 'function') return;

  const dialog = document.getElementById('FfWaitlist');
  if (!dialog) return;

  const FORM_ID = 'FfWaitlistForm';
  const STORAGE_KEY = 'ff-waitlist';
  const TAG_LIMIT = 255;

  const form = document.getElementById(FORM_ID);
  const tagsInput = dialog.querySelector('[data-waitlist-tags]');
  const summary = dialog.querySelector('[data-waitlist-summary]');
  const list = dialog.querySelector('[data-waitlist-items]');
  const petLine = dialog.querySelector('[data-waitlist-pet]');
  const fields = dialog.querySelectorAll('[data-waitlist-fields]');
  const done = dialog.querySelector('[data-waitlist-done]');
  const email = dialog.querySelector('#FfWaitlistEmail');
  const heading = dialog.querySelector('#FfWaitlistHeading');
  const submitButton = dialog.querySelector('[data-waitlist-submit]');

  let opener = null;
  let current = { items: [], pet: null };
  let request = 0;

  /* ----- tags ----- */

  // Shopify splits tags on commas and caps each one at 255 characters.
  const clean = (text) =>
    String(text || '')
      .replace(/,/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  const tagFor = (item) => {
    const name = [clean(item.title), clean(item.variant)].filter(Boolean).join(' - ');
    return `waitlist: ${name}`.slice(0, TAG_LIMIT).trim();
  };

  const tagsFor = (items) => Array.from(new Set(['waitlist', ...items.filter((item) => item.title).map(tagFor)])).join(', ');

  /* ----- products ----- */

  const productCache = new Map();

  const fetchProduct = (handle) => {
    if (!productCache.has(handle)) {
      const root = window.Shopify?.routes?.root || '/';
      const promise = fetch(`${root}products/${encodeURIComponent(handle)}.js`, { headers: { Accept: 'application/json' } })
        .then((response) => (response.ok ? response.json() : Promise.reject(new Error(response.statusText))))
        .catch((error) => {
          productCache.delete(handle);
          throw error;
        });
      productCache.set(handle, promise);
    }
    return productCache.get(handle);
  };

  // A product form knows its variant id and quantity; the title and the
  // variant's name come from the product's JSON.
  const resolve = async (item) => {
    if (item.title || !item.handle) return item;
    try {
      const product = await fetchProduct(item.handle);
      const variant = product.variants.find((entry) => String(entry.id) === String(item.variantId));
      const variantTitle = variant && variant.title !== 'Default Title' ? variant.title : '';
      return { ...item, title: product.title, variant: variantTitle };
    } catch (error) {
      return { ...item, title: item.handle.replace(/-/g, ' ') };
    }
  };

  // The letter charms typed into "Add your pet's name" (ff-name-letters.js)
  // go with the product, one row per letter and colour, plus the name itself.
  const nameLettersFor = (productForm) => {
    // form.id would return the hidden input named "id".
    const formId = productForm.getAttribute('id');
    const letters = formId && document.querySelector(`ff-name-letters[data-form="${CSS.escape(formId)}"]`);
    if (!letters?.slots?.length) return { items: [], pet: null };

    const rows = new Map();
    letters.slots.forEach((slot) => {
      const variant = typeof letters.variantFor === 'function' ? letters.variantFor(slot) : null;
      const key = variant?.id ?? `${slot.letter.letter} ${slot.color}`;
      const row = rows.get(key) || {
        title: slot.letter.title || slot.letter.letter,
        variant: variant?.color ?? slot.color ?? '',
        quantity: 0,
      };
      row.quantity += 1;
      rows.set(key, row);
    });

    const name = letters.input?.value.trim();
    return {
      items: Array.from(rows.values()),
      pet: name ? { label: letters.dataset.nameProperty || '', value: name } : null,
    };
  };

  /* ----- rendering ----- */

  const renderSummary = ({ items, pet }) => {
    list.replaceChildren(
      ...items.map((item) => {
        const li = document.createElement('li');
        li.className = 'ff-waitlist__item';

        const name = document.createElement('span');
        name.className = 'ff-waitlist__item-title';
        name.textContent = item.title || '…';
        li.append(name);

        if (item.variant) {
          const variant = document.createElement('span');
          variant.className = 'ff-waitlist__item-variant';
          variant.textContent = item.variant;
          li.append(variant);
        }

        const quantity = document.createElement('span');
        quantity.className = 'ff-waitlist__item-quantity';
        quantity.textContent = `× ${item.quantity}`;
        quantity.setAttribute('aria-label', `${dialog.dataset.quantityLabel || 'Quantity'}: ${item.quantity}`);
        li.append(quantity);

        return li;
      })
    );

    petLine.hidden = !pet?.value;
    petLine.textContent = pet?.value ? `${pet.label || 'Name'}: ${pet.value}` : '';
    summary.hidden = !items.length && !pet?.value;
  };

  const setView = (view) => {
    const isDone = view === 'success';
    fields.forEach((element) => (element.hidden = isDone));
    done.hidden = !isDone;
    const success = dialog.querySelector('[data-waitlist-success]');
    const error = dialog.querySelector('[data-waitlist-error]');
    if (success) success.hidden = view !== 'success';
    if (error) error.hidden = view !== 'error';
    if (view === 'error') {
      email.setAttribute('aria-invalid', 'true');
      email.setAttribute('aria-describedby', ['FfWaitlistError', email.getAttribute('aria-describedby')].filter(Boolean).join(' '));
    } else {
      email.removeAttribute('aria-invalid');
    }
  };

  const showModal = (focusTarget) => {
    if (!dialog.open) dialog.showModal();
    document.documentElement.classList.add('ff-waitlist-open');
    (focusTarget || email).focus();
  };

  /* ----- public API ----- */

  // items: [{ title, variant, quantity }] or [{ handle, variantId, quantity }]
  // pet: { label, value } or null
  const open = async ({ items = [], pet = null, opener: source = null } = {}) => {
    opener = source || (document.activeElement !== document.body ? document.activeElement : null);

    // Dawn's quick-add popup traps focus, which would pull it out of this
    // dialog. Close it first and give focus back to the card that opened it.
    const modal = opener?.closest?.('quick-add-modal, modal-dialog');
    if (modal?.hasAttribute('open') && typeof modal.hide === 'function') {
      const cardButton = modal.openedBy;
      modal.hide(true);
      opener = cardButton || null;
    }

    const id = ++request;

    current = { items: items.map((item) => ({ ...item, quantity: Math.max(1, Number(item.quantity) || 1) })), pet };
    setView('form');
    renderSummary(current);
    tagsInput.value = tagsFor(current.items);
    submitButton.disabled = current.items.some((item) => !item.title);
    showModal();

    const resolved = await Promise.all(current.items.map(resolve));
    if (id !== request) return;
    current = { ...current, items: resolved };
    renderSummary(current);
    tagsInput.value = tagsFor(current.items);
    submitButton.disabled = false;
  };

  const close = () => {
    if (dialog.open) dialog.close();
  };

  window.FurflapsWaitlist = { open, close };

  /* ----- events ----- */

  dialog.addEventListener('close', () => {
    document.documentElement.classList.remove('ff-waitlist-open');
    request++;
    if (opener?.isConnected) opener.focus();
    opener = null;
  });

  dialog.addEventListener('click', (event) => {
    if (event.target.closest('[data-waitlist-close]')) return close();
    // A click on the backdrop lands on the dialog element itself.
    if (event.target === dialog) close();
  });

  // Remember what this signup was for, to show it again after the reload.
  form.addEventListener('submit', () => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(current));
    } catch (error) {
      /* storage can be full or blocked; the message still shows */
    }
  });

  // Capture phase on window runs before every form's own submit listener and
  // before ff-name-letters.js, which listens on document.
  window.addEventListener(
    'submit',
    (event) => {
      const productForm = event.target;
      if (!(productForm instanceof HTMLFormElement)) return;
      if (productForm.querySelector('input[name="form_type"]')?.value !== 'product') return;

      event.preventDefault();
      event.stopImmediatePropagation();

      const submitter = event.submitter;
      if (submitter?.disabled || submitter?.getAttribute('aria-disabled') === 'true') return;

      const data = new FormData(productForm);
      const variantId = data.get('id');
      if (!variantId) return;

      const letters = nameLettersFor(productForm);
      open({
        items: [{ handle: productForm.dataset.productHandle, variantId, quantity: data.get('quantity') }, ...letters.items],
        pet: letters.pet,
        // The sticky bar clicks the real button, so focus is on the bar.
        opener: document.activeElement && document.activeElement !== document.body ? document.activeElement : submitter,
      });
    },
    true
  );

  /* ----- after the signup reloads the page ----- */

  // Every customer form on the page shows the posted state after any signup.
  // Re-render the other ones (the newsletters) from a fresh request so they
  // don't say "Thanks for subscribing" for a waitlist signup.
  const refreshOtherSignups = async () => {
    const ids = Array.from(document.querySelectorAll('input[name="form_type"][value="customer"]'))
      .map((input) => input.form)
      .filter((other) => other && other.id !== FORM_ID)
      .map((other) => other.closest('.shopify-section')?.id.replace(/^shopify-section-/, ''))
      .filter((id, index, all) => id && all.indexOf(id) === index);

    try {
      if (ids.length) {
        const response = await fetch(`${window.location.pathname}?sections=${ids.join(',')}`);
        const sections = await response.json();
        ids.forEach((id) => {
          const element = document.getElementById(`shopify-section-${id}`);
          if (element && sections[id]) element.outerHTML = sections[id];
        });
      }
    } catch (error) {
      /* leave them as they are */
    } finally {
      document.documentElement.classList.remove('ff-waitlist-posted');
    }
  };

  const reopenAfterPost = () => {
    const success = dialog.querySelector('[data-waitlist-success]');
    const error = dialog.querySelector('[data-waitlist-error]');

    if (window.location.hash !== `#${FORM_ID}` || (!success && !error)) {
      // A newsletter signup also renders these; they don't belong here.
      success?.remove();
      error?.remove();
      document.documentElement.classList.remove('ff-waitlist-posted');
      return;
    }

    let saved = { items: [], pet: null };
    try {
      saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null') || saved;
    } catch (_) {
      /* nothing saved */
    }

    current = saved;
    renderSummary(current);
    tagsInput.value = tagsFor(current.items || []);

    if (success && !error) {
      sessionStorage.removeItem(STORAGE_KEY);
      setView('success');
      showModal(heading);
    } else {
      setView('error');
      showModal(email);
    }

    // Reloading or sharing the page shouldn't reopen it.
    const url = new URL(window.location.href);
    url.hash = '';
    url.searchParams.delete('customer_posted');
    window.history.replaceState(window.history.state, '', url);

    refreshOtherSignups();
  };

  // The dialog sits at the end of <body>, so the newsletters are parsed by now.
  reopenAfterPost();
})();
