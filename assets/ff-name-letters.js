/*
 * "Add your pet's name" on the Furflaps product page.
 *
 * State is one list of slots, a slot per letter of the typed name:
 *   slots[]  { letter, color }   letter is an entry of the data's letters
 * Every change updates that list and calls render(), the only place that
 * touches the DOM. The panel starts closed; closing it, or Remove name, empties
 * the list, so a closed panel never adds letters.
 *
 * Add to cart: the product form's own submit is caught first. The letters go
 * to the cart in one request, then the form is submitted again untouched, so
 * the theme adds the product and opens the cart with the letters already in
 * it. A letter request that fails leaves the product out too, and says why.
 */
if (!customElements.get('ff-name-letters')) {
  customElements.define(
    'ff-name-letters',
    class FfNameLetters extends HTMLElement {
      connectedCallback() {
        if (!this.initialized) this.init();
        document.addEventListener('submit', this.onSubmit, true);
      }

      disconnectedCallback() {
        document.removeEventListener('submit', this.onSubmit, true);
      }

      init() {
        this.initialized = true;

        let data = {};
        try {
          data = JSON.parse(this.querySelector('[data-name-data]').textContent);
        } catch (error) {
          data = {};
        }
        this.letters = new Map((data.letters || []).map((entry) => [entry.letter, entry]));
        this.palette = data.palette || [];
        this.setColors = data.setColors || {};

        this.toggle = this.querySelector('[data-name-toggle]');
        this.body = this.querySelector('[data-name-body]');
        this.removeButton = this.querySelector('[data-name-remove]');
        this.input = this.querySelector('[data-name-input]');
        this.clearButton = this.querySelector('[data-name-clear]');
        this.message = this.querySelector('[data-name-message]');
        this.tiles = this.querySelector('[data-name-tiles]');
        this.colors = this.querySelector('[data-name-colors]');
        this.label = this.querySelector('[data-name-label]');
        this.swatches = this.querySelector('[data-name-swatches]');
        this.allButton = this.querySelector('[data-name-all]');
        this.summary = this.querySelector('[data-name-summary]');

        this.slots = [];
        this.active = 0;
        this.lastColor = '';

        this.swatches.replaceChildren(
          ...this.palette.map((color) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'ff-name__swatch';
            button.dataset.color = color.value;
            if (color.style) button.setAttribute('style', color.style);
            const text = document.createElement('span');
            text.className = 'visually-hidden';
            text.textContent = color.value;
            button.append(text);
            return button;
          })
        );

        this.onSubmit = this.onSubmit.bind(this);
        this.toggle.addEventListener('click', () => {
          if (this.body.hidden) {
            this.body.hidden = false;
            this.render();
            this.input.focus();
          } else {
            this.removeName();
          }
        });
        this.removeButton.addEventListener('click', () => {
          this.removeName();
          this.toggle.focus();
        });
        this.input.addEventListener('input', () => this.onInput());
        this.clearButton.addEventListener('click', () => {
          this.input.value = '';
          this.onInput();
          this.input.focus();
        });
        this.tiles.addEventListener('click', (event) => {
          const tile = event.target.closest('[data-slot]');
          if (!tile) return;
          this.active = Number(tile.dataset.slot);
          this.render();
        });
        this.swatches.addEventListener('click', (event) => {
          const swatch = event.target.closest('[data-color]');
          if (swatch && !swatch.disabled) this.setColor(swatch.dataset.color);
        });
        this.allButton?.addEventListener('click', () => this.applyToAll());

        this.render();
      }

      /* ----- state ----- */

      // Accents fold onto their base letter, so "Zoé" finds the E charm.
      normalize(char) {
        return char.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();
      }

      variantFor(slot) {
        return slot.letter.variants.find((variant) => variant.color === slot.color) || slot.letter.variants[0];
      }

      // The colour a letter wears: the one asked for if that charm comes in it,
      // or else the first colour of that charm in stock.
      colorFor(letter, wanted) {
        const exact = letter.variants.find((variant) => variant.color === wanted && variant.available);
        if (exact) return exact.color;
        return (letter.variants.find((variant) => variant.available) || letter.variants[0]).color;
      }

      // New letters take the colour the customer last chose. Before that, the
      // first colour that differs from the product's own, so the name shows.
      startColor() {
        if (this.lastColor) return this.lastColor;
        const form = document.getElementById(this.dataset.form);
        const setColor = this.setColors[form?.querySelector('[name="id"]')?.value];
        return (this.palette.find((color) => color.value !== setColor) || this.palette[0] || {}).value;
      }

      onInput() {
        const previous = this.slots;
        const slots = [];
        const missing = [];

        Array.from(this.input.value).forEach((char) => {
          if (!/[\p{L}\p{N}]/u.test(char)) return;
          const letter = this.letters.get(this.normalize(char));
          if (!letter || !letter.variants.some((variant) => variant.available)) {
            if (!missing.includes(char.toUpperCase())) missing.push(char.toUpperCase());
            return;
          }
          // The same letter in the same place keeps the colour it was given.
          const before = previous[slots.length];
          const color = before?.letter === letter ? before.color : this.colorFor(letter, this.startColor());
          slots.push({ letter, color });
        });

        if (slots.length !== previous.length) this.active = Math.max(0, slots.length - 1);
        this.slots = slots;
        this.active = Math.min(this.active, Math.max(0, slots.length - 1));
        this.showMessage(
          missing.length ? (this.dataset.missingMessage || '').replace('{letters}', missing.join(', ')) : ''
        );
        this.render();
      }

      removeName() {
        this.input.value = '';
        this.onInput();
        this.body.hidden = true;
        this.render();
      }

      setColor(value) {
        const slot = this.slots[this.active];
        if (!slot) return;
        slot.color = this.colorFor(slot.letter, value);
        this.lastColor = value;
        this.render();
      }

      applyToAll() {
        const slot = this.slots[this.active];
        if (!slot) return;
        this.slots.forEach((other) => (other.color = this.colorFor(other.letter, slot.color)));
        this.lastColor = slot.color;
        this.render();
      }

      /* ----- render ----- */

      fill(template, slot, position) {
        return (template || '')
          .replace('{position}', position + 1)
          .replace('{letter}', slot.letter.letter)
          .replace('{color}', slot.color || '');
      }

      render() {
        const hasSlots = this.slots.length > 0;
        this.toggle.setAttribute('aria-expanded', String(!this.body.hidden));
        this.clearButton.hidden = !this.input.value;
        this.tiles.hidden = !hasSlots;
        this.colors.hidden = !hasSlots || !this.palette.length;

        // Tiles are rebuilt only when the letters change, so a tapped tile
        // keeps focus while its colour changes.
        const key = this.slots.map((slot) => slot.letter.letter).join('');
        if (this.tilesKey !== key) {
          this.tilesKey = key;
          this.tiles.replaceChildren(
            ...this.slots.map((slot, position) => {
              const tile = document.createElement('button');
              tile.type = 'button';
              tile.className = 'ff-name__tile';
              tile.dataset.slot = position;
              tile.innerHTML =
                '<img class="ff-name__image" alt="" width="44" height="44" hidden>' +
                '<span class="ff-name__char"></span><span class="ff-name__dot"></span>';
              tile.querySelector('.ff-name__char').textContent = slot.letter.letter;
              return tile;
            })
          );
        }

        Array.from(this.tiles.children).forEach((tile, position) => {
          const slot = this.slots[position];
          const image = this.variantFor(slot)?.image;
          const img = tile.querySelector('.ff-name__image');
          img.hidden = !image;
          if (image && img.getAttribute('src') !== image) img.src = image;
          tile.querySelector('.ff-name__dot').setAttribute('style', this.swatchStyle(slot.color));
          tile.setAttribute('aria-pressed', String(position === this.active));
          tile.setAttribute('aria-label', this.fill(this.dataset.tileLabel, slot, position));
        });

        if (!hasSlots) {
          this.summary.textContent = '';
          return;
        }

        const slot = this.slots[this.active];
        this.label.textContent = this.fill(this.dataset.colorLabel, slot, this.active);
        Array.from(this.swatches.children).forEach((swatch) => {
          const value = swatch.dataset.color;
          const chosen = slot.color === value;
          const variant = slot.letter.variants.find((item) => item.color === value);
          swatch.setAttribute('aria-pressed', String(chosen));
          swatch.disabled = !variant || !variant.available;
        });

        const total = this.slots.reduce((sum, item) => sum + (this.variantFor(item)?.price || 0), 0);
        this.summary.textContent = (this.dataset.summary || '{count} · {price}')
          .replace('{count}', this.slots.length)
          .replace('{price}', this.formatMoney(total));
      }

      swatchStyle(value) {
        return this.palette.find((color) => color.value === value)?.style || '';
      }

      showMessage(text) {
        this.message.textContent = text;
        this.message.hidden = !text;
      }

      // Mirrors Shopify's money formatting, as the builder does.
      formatMoney(cents) {
        const format = this.dataset.moneyFormat || '${{amount}}';
        const placeholder = /\{\{\s*(\w+)\s*\}\}/;
        const token = format.match(placeholder);
        if (!token) return format;

        const withDelimiters = (precision, thousands = ',', decimal = '.') => {
          const [whole, fraction] = (cents / 100).toFixed(precision).split('.');
          return whole.replace(/(\d)(?=(\d\d\d)+(?!\d))/g, `$1${thousands}`) + (fraction ? decimal + fraction : '');
        };

        const amounts = {
          amount: () => withDelimiters(2),
          amount_no_decimals: () => withDelimiters(0),
          amount_with_comma_separator: () => withDelimiters(2, '.', ','),
          amount_no_decimals_with_comma_separator: () => withDelimiters(0, '.', ','),
          amount_with_space_separator: () => withDelimiters(2, ' ', ','),
          amount_no_decimals_with_space_separator: () => withDelimiters(0, ' ', ','),
          amount_with_apostrophe_separator: () => withDelimiters(2, "'"),
        };

        return format.replace(placeholder, (amounts[token[1]] || amounts.amount)());
      }

      /* ----- add to cart ----- */

      // One line per letter variant, the same lines and properties the
      // builder sends: the name as typed, and the letters in order with their
      // colours once the same letter wears two colours.
      buildItems() {
        const quantities = new Map();
        this.slots.forEach((slot) => {
          const id = this.variantFor(slot).id;
          quantities.set(id, (quantities.get(id) || 0) + 1);
        });

        const properties = {};
        const name = this.input.value.trim();
        if (name) properties[this.dataset.nameProperty || 'Name'] = name;

        const firstColor = new Map();
        const mixed = this.slots.some((slot) => {
          if (!firstColor.has(slot.letter)) firstColor.set(slot.letter, slot.color);
          return firstColor.get(slot.letter) !== slot.color;
        });
        if (mixed) {
          properties[this.dataset.layoutProperty || 'Letter colours'] = this.slots
            .map((slot) => `${slot.letter.letter} ${slot.color}`)
            .join(' · ');
        }

        return Array.from(quantities, ([id, quantity]) => ({ id, quantity, properties }));
      }

      async onSubmit(event) {
        // getAttribute, not form.id: the product form's variant input is
        // named "id", and form.id returns that input.
        const form = event.target;
        if (this.passing || !this.slots.length || form?.getAttribute?.('id') !== this.dataset.form) return;

        event.preventDefault();
        event.stopImmediatePropagation();

        const button = form.querySelector('[type="submit"]');
        if (this.busy || button?.getAttribute('aria-disabled') === 'true' || button?.disabled) return;

        this.busy = true;
        this.showMessage('');
        button?.setAttribute('aria-disabled', 'true');
        button?.classList.add('loading');
        button?.querySelector('.loading__spinner')?.classList.remove('hidden');

        let added = false;
        try {
          const config =
            typeof fetchConfig === 'function'
              ? fetchConfig('javascript')
              : { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/javascript' } };
          const response = await fetch(this.dataset.cartAddUrl, {
            ...config,
            body: JSON.stringify({ items: this.buildItems() }),
          });
          const data = await response.json();
          if (data.status) throw new Error(data.description || data.message);
          added = true;
        } catch (error) {
          this.showMessage(error.message);
        } finally {
          this.busy = false;
          button?.removeAttribute('aria-disabled');
          button?.classList.remove('loading');
          button?.querySelector('.loading__spinner')?.classList.add('hidden');
        }

        if (!added) return;
        // A form ignores requestSubmit() while its first submit event is still
        // being dispatched, which a fast response can land inside. The next
        // task is always clear of it.
        setTimeout(() => {
          this.passing = true;
          form.requestSubmit();
          this.passing = false;
        });
      }
    }
  );
}
