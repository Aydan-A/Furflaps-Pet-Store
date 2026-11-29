/*
 * "Pick - Pair - Play!" product builder.
 *
 * One custom element owns the whole flow. There is a single state tree:
 *
 *   steps[]  { index, required, max, completed, cards[], slots[], textInput, ... }
 *   cards[]  { productId, variants[], selectedOptions[], quantity, selected }
 *   slots[]  { card, selectedOptions[] }, one per letter of a matched name
 *
 * Every interaction mutates that state and then calls render(), which is the
 * only place that touches the DOM. Nothing is read back out of the markup, so
 * prices, summaries, the cart payload and the open step can never disagree.
 */
if (!customElements.get('dress-up-steps')) {
  customElements.define(
    'dress-up-steps',
    class DressUpSteps extends HTMLElement {
      connectedCallback() {
        this.pickCounter = 0;
        this.steps = Array.from(this.querySelectorAll('[data-dress-step]')).map((el, index) => {
          const step = {
            el,
            index,
            panel: el.querySelector('[data-dress-panel]'),
            track: el.querySelector('[data-dress-track]'),
            progress: el.querySelector('[data-dress-progress]'),
            toggle: el.querySelector('[data-dress-toggle]'),
            pill: el.querySelector('[data-dress-pill]'),
            pillText: el.querySelector('[data-dress-pill-text]'),
            pillImage: el.querySelector('[data-dress-pill-image]'),
            priceEl: el.querySelector('[data-dress-price]'),
            saveButton: el.querySelector('[data-dress-save]'),
            checkoutButton: el.querySelector('[data-dress-checkout]'),
            errorEl: el.querySelector('[data-dress-error]'),
            textInput: el.querySelector('[data-dress-text]'),
            matchButton: el.querySelector('[data-dress-match]'),
            nameEl: el.querySelector('[data-dress-name]'),
            nameLetters: el.querySelector('[data-dress-name-letters]'),
            nameColors: el.querySelector('[data-dress-name-colors]'),
            nameLabel: el.querySelector('[data-dress-name-label]'),
            nameSwatches: el.querySelector('[data-dress-name-swatches]'),
            slots: [],
            activeSlot: null,
            arrows: Array.from(el.querySelectorAll('[data-dress-scroll]')),
            required: el.hasAttribute('data-required'),
            isFinal: el.hasAttribute('data-final'),
            max: Math.max(1, Number(el.dataset.max) || 1),
            completed: false,
          };
          step.cards = Array.from(el.querySelectorAll('[data-dress-card]')).map((cardEl) => this.buildCard(cardEl, step));
          return step;
        });

        this.removeEventListener('click', this.handleClick);
        this.removeEventListener('change', this.handleChange);
        this.removeEventListener('input', this.handleInput);
        this.removeEventListener('keydown', this.handleKeydown);
        window.removeEventListener('resize', this.handleResize);
        this.addEventListener('click', this.handleClick);
        this.addEventListener('change', this.handleChange);
        this.addEventListener('input', this.handleInput);
        this.addEventListener('keydown', this.handleKeydown);
        window.addEventListener('resize', this.handleResize);

        if (window.Shopify?.designMode) {
          this.addEventListener('shopify:block:select', this.handleBlockSelect);
        }

        this.steps.forEach((step) => {
          if (!step.track) return;
          step.onScroll = () => this.renderArrows(step);
          step.track.addEventListener('scroll', step.onScroll, { passive: true });
        });

        // The Theme Editor rebuilds the section after every setting change.
        // Reopen the step being edited, or a new collection lands in a closed
        // panel and looks as if nothing was picked.
        const editedIndex = window.Shopify?.designMode
          ? this.steps.findIndex((step) => step.el.dataset.blockId === DressUpSteps.editedBlock)
          : -1;
        this.open(Math.max(0, editedIndex));
        this.render();
      }

      disconnectedCallback() {
        this.removeEventListener('click', this.handleClick);
        this.removeEventListener('change', this.handleChange);
        this.removeEventListener('input', this.handleInput);
        this.removeEventListener('keydown', this.handleKeydown);
        this.removeEventListener('shopify:block:select', this.handleBlockSelect);
        window.removeEventListener('resize', this.handleResize);
        this.steps.forEach((step) => step.track?.removeEventListener('scroll', step.onScroll));
      }

      buildCard(el, step) {
        let variants = [];
        try {
          variants = JSON.parse(el.querySelector('[data-dress-variants]')?.textContent || '[]');
        } catch (error) {
          variants = [];
        }

        let selectedOptions = [];
        try {
          selectedOptions = JSON.parse(el.dataset.selectedOptions || '[]');
        } catch (error) {
          selectedOptions = variants[0]?.options?.slice() || [];
        }

        const card = {
          el,
          step,
          variants,
          selectedOptions,
          productId: el.dataset.productId,
          title: el.dataset.productTitle,
          defaultImage: el.dataset.defaultImage || '',
          image: el.dataset.defaultImage || '',
          pickButton: el.querySelector('[data-dress-pick]'),
          imageEl: el.querySelector('.ds-card__image'),
          quantityValue: el.querySelector('[data-dress-quantity-value]'),
          quantityDown: el.querySelector('[data-dress-quantity-change="-1"]'),
          optionButtons: Array.from(el.querySelectorAll('[data-dress-option]')),
          optionSelects: Array.from(el.querySelectorAll('[data-dress-option-select]')),
          // The values each letter can wear, with the inline style that paints
          // each one, so a tile offers the same swatches as its card. Colour
          // options when the card has one; otherwise whatever option buttons it
          // shows, so a colour option named in another language still works.
          colors: this.letterValues(el),
          quantity: 1,
          selected: false,
          order: 0,
        };

        return card;
      }

      letterValues(el) {
        const colors = el.querySelectorAll('[data-dress-option][data-dress-color]');
        const buttons = colors.length ? colors : el.querySelectorAll('[data-dress-option]');
        return Array.from(buttons).map((button) => ({
          index: Number(button.dataset.optionIndex),
          value: button.dataset.value,
          style: button.getAttribute('style') || '',
        }));
      }

      /* ----- derived state ----- */

      // The variant matching every option the customer has chosen on this card,
      // or on one letter of the name that card stands for.
      variantFor(card, options = card.selectedOptions) {
        if (!card.variants.length) return null;
        const match = card.variants.find((variant) => options.every((value, index) => variant.options[index] === value));
        return match || card.variants[0];
      }

      // Every unit a pick puts in the cart, one line per variant. A letter the
      // name uses twice can wear a different colour each time, so its units
      // come from the name's slots; any beyond them, and every card picked by
      // hand, wear the card's own options.
      linesFor(card) {
        const slots = card.step.slots.filter((slot) => slot.card === card);
        const lines = new Map();
        const add = (variant, quantity) => {
          if (!variant || quantity < 1) return;
          const line = lines.get(variant.id) || { variant, quantity: 0 };
          line.quantity += quantity;
          lines.set(variant.id, line);
        };

        slots.forEach((slot) => add(this.variantFor(card, slot.selectedOptions), 1));
        add(this.variantFor(card), card.quantity - slots.length);
        return Array.from(lines.values());
      }

      selectionsFor(step) {
        return step.cards.filter((card) => card.selected).sort((a, b) => a.order - b.order);
      }

      textFor(step) {
        return step.textInput ? step.textInput.value.trim() : '';
      }

      isValid(step) {
        if (!this.selectionsFor(step).length) return !step.required;

        if (step.textInput?.hasAttribute('data-text-required') && !this.textFor(step)) return false;
        return true;
      }

      // A step counts towards the cart once it is saved. The final step has no
      // save button of its own, so pressing the CTA confirms it.
      isConfirmed(step) {
        return step.isFinal ? this.isValid(step) : step.completed;
      }

      canOpen(index) {
        return this.steps.slice(0, index).every((step) => !step.required || this.isValid(step));
      }

      total() {
        return this.steps.reduce(
          (sum, step) =>
            sum +
            this.selectionsFor(step).reduce(
              (stepSum, card) =>
                stepSum + this.linesFor(card).reduce((lineSum, line) => lineSum + line.variant.price * line.quantity, 0),
              0
            ),
          0
        );
      }

      /* ----- rendering ----- */

      render() {
        const money = this.formatMoney(this.total());
        const ready = this.steps.every((step) => !step.required || this.isConfirmed(step));

        this.steps.forEach((step) => {
          const isOpen = !step.panel.hidden;
          const selections = this.selectionsFor(step);

          // The open step owns the price and the button; a closed row shows
          // its pill instead. CSS hides the actions, so they never flash
          // before this runs.
          step.el.classList.toggle('ds-step--open', isOpen);

          if (step.priceEl) step.priceEl.textContent = money;
          step.toggle?.setAttribute('aria-disabled', String(!this.canOpen(step.index)));
          if (step.saveButton) step.saveButton.setAttribute('aria-disabled', String(!this.isValid(step)));
          if (step.matchButton) step.matchButton.setAttribute('aria-disabled', String(!this.textFor(step)));
          if (step.checkoutButton) step.checkoutButton.setAttribute('aria-disabled', String(!ready));

          this.renderPill(step, isOpen, selections);
          this.renderName(step);
          // At the cap, the cards you cannot add read as unavailable rather
          // than looking pickable and refusing.
          const atLimit = step.max > 1 && selections.length >= step.max;
          step.cards.forEach((card) => this.renderCard(card, atLimit));
          this.renderArrows(step);
        });
      }

      renderCard(card, atLimit) {
        card.el.classList.toggle('ds-card--selected', card.selected);
        card.el.classList.toggle('ds-card--blocked', Boolean(atLimit) && !card.selected);
        card.pickButton?.setAttribute('aria-pressed', String(card.selected));
        if (card.quantityValue) card.quantityValue.textContent = card.quantity;
        if (card.quantityDown) card.quantityDown.disabled = card.quantity <= 1;

        // A card the name uses marks every value its letters wear, so two Ls in
        // two colours both show on the L card.
        const slots = card.step.slots.filter((slot) => slot.card === card);
        const worn = slots.map((slot) => slot.selectedOptions);
        if (card.quantity > slots.length) worn.push(card.selectedOptions);

        card.optionButtons.forEach((button) => {
          const index = Number(button.dataset.optionIndex);
          const value = button.dataset.value;
          const chosen = worn.some((options) => options[index] === value);

          button.setAttribute('aria-pressed', String(chosen));
          button.classList.toggle('ds-card__value--active', chosen);
          button.classList.toggle('ds-card__value--unavailable', !this.optionAvailable(card, index, value));
        });

        card.optionSelects.forEach((select) => {
          const index = Number(select.dataset.optionIndex);
          select.value = card.selectedOptions[index] ?? select.value;
          Array.from(select.options).forEach((option) => {
            option.disabled = !this.optionAvailable(card, index, option.value);
          });
        });
      }

      // Is there an available variant carrying this value, alongside whatever
      // else the customer has already chosen on this card or letter?
      optionAvailable(card, index, value, options = card.selectedOptions) {
        return card.variants.some(
          (item) =>
            item.available &&
            item.options[index] === value &&
            options.every((option, i) => i === index || item.options[i] === option)
        );
      }

      // The matched name, one tile per letter in the name's order, and the
      // colours of the tile being edited. Tiles are only rebuilt when the
      // letters themselves change, so the one a customer just tapped keeps
      // focus while its colour changes.
      renderName(step) {
        if (!step.nameEl) return;

        const hasColors = step.slots.some((slot) => slot.card.colors.length);
        step.nameEl.hidden = !hasColors;
        if (!hasColors) return;

        const key = step.slots.map((slot) => slot.card.productId).join(',');
        if (step.nameKey !== key) {
          step.nameKey = key;
          step.nameLetters.replaceChildren(
            ...step.slots.map((slot, position) => {
              const tile = document.createElement('button');
              tile.type = 'button';
              tile.className = 'ds-name__letter';
              tile.dataset.dressSlot = position;
              tile.innerHTML =
                '<img class="ds-name__image" alt="" width="44" height="44" hidden>' +
                '<span class="ds-name__char"></span><span class="ds-name__dot" hidden></span>';
              tile.querySelector('.ds-name__char').textContent = this.letterFor(slot.card);
              return tile;
            })
          );
        }

        Array.from(step.nameLetters.children).forEach((tile, position) => {
          const slot = step.slots[position];
          const variant = this.variantFor(slot.card, slot.selectedOptions);
          const color = this.colorFor(slot);
          const image = variant?.image || slot.card.defaultImage;
          const img = tile.querySelector('.ds-name__image');
          const dot = tile.querySelector('.ds-name__dot');

          tile.setAttribute('aria-pressed', String(slot === step.activeSlot));
          tile.setAttribute('aria-label', this.slotLabel(slot, position, this.dataset.letterTileLabel || 'Letter {position}, {letter}, {color}'));
          img.hidden = !image;
          if (image && img.getAttribute('src') !== image) img.src = image;
          dot.hidden = !color?.style;
          dot.setAttribute('style', color?.style || '');
        });

        const slot = step.activeSlot;
        step.nameColors.hidden = !slot?.card.colors.length;
        if (step.nameColors.hidden) return;

        step.nameLabel.textContent = this.slotLabel(slot, step.slots.indexOf(slot), this.dataset.letterColorLabel || 'Colour for letter {position} ({letter})');
        if (step.swatchesFor !== slot.card) {
          step.swatchesFor = slot.card;
          step.nameSwatches.replaceChildren(
            ...slot.card.colors.map((color) => {
              const button = document.createElement('button');
              button.type = 'button';
              button.className = `ds-card__value${color.style ? ' ds-card__value--swatch' : ''}`;
              button.dataset.dressSlotOption = '';
              button.dataset.optionIndex = color.index;
              button.dataset.value = color.value;
              if (color.style) button.setAttribute('style', color.style);
              const text = document.createElement('span');
              if (color.style) text.className = 'visually-hidden';
              text.textContent = color.value;
              button.append(text);
              return button;
            })
          );
        }

        Array.from(step.nameSwatches.children).forEach((button) => {
          const index = Number(button.dataset.optionIndex);
          const value = button.dataset.value;
          const chosen = slot.selectedOptions[index] === value;
          button.setAttribute('aria-pressed', String(chosen));
          button.classList.toggle('ds-card__value--active', chosen);
          button.classList.toggle(
            'ds-card__value--unavailable',
            !this.optionAvailable(slot.card, index, value, slot.selectedOptions)
          );
        });
      }

      // The colour a letter of the name currently wears, with its swatch.
      colorFor(slot) {
        return slot.card.colors.find((color) => slot.selectedOptions[color.index] === color.value);
      }

      slotLabel(slot, position, template) {
        return (template || '{letter}')
          .replace('{position}', position + 1)
          .replace('{letter}', this.letterFor(slot.card))
          .replace('{color}', this.colorFor(slot)?.value || '');
      }

      renderPill(step, isOpen, selections) {
        if (!step.pill || !step.pillText) return;

        const text = this.textFor(step);
        const parts = selections.flatMap((card) =>
          this.linesFor(card).map((line) => {
            const options = line.variant.options.filter((value) => value && value !== 'Default Title');
            const label = [card.title, options.join(' / ')].filter(Boolean).join(' — ');
            return line.quantity > 1 ? `${label} × ${line.quantity}` : label;
          })
        );
        if (text) parts.unshift(text);

        step.pill.hidden = isOpen || !parts.length;
        if (step.pill.hidden) return;

        step.pillText.textContent = parts.join(' / ');
        // A step can be summarised by its text alone, with nothing picked yet.
        const first = selections[0];
        const image = first?.image;
        if (step.pillImage) {
          step.pillImage.hidden = !image;
          if (image) step.pillImage.src = image;
        }
      }

      // The phone-only scroll cue is driven by the same scroll, open and resize
      // events as the arrows, so it is rendered from here rather than wiring up
      // a second set of listeners for it.
      renderProgress(step) {
        if (!step.progress || !step.track) return;

        const maxScroll = step.track.scrollWidth - step.track.clientWidth;
        step.progress.hidden = maxScroll <= 1;
        if (step.progress.hidden) return;

        // The thumb is as long a share of the bar as the visible part of the
        // track is of its full width, and slides across the rest as it scrolls.
        const visible = step.track.clientWidth / step.track.scrollWidth;
        const travelled = step.track.scrollLeft / maxScroll;
        step.progress.style.setProperty('--ds-progress-size', `${(visible * 100).toFixed(2)}%`);
        step.progress.style.setProperty('--ds-progress-offset', `${(travelled * (1 - visible) * 100).toFixed(2)}%`);
      }

      renderArrows(step) {
        this.renderProgress(step);
        if (!step.arrows.length || !step.track) return;
        const maxScroll = step.track.scrollWidth - step.track.clientWidth - 1;
        const scrollable = maxScroll > 0;
        step.arrows.forEach((arrow) => {
          const forward = Number(arrow.dataset.dressScroll) > 0;
          arrow.disabled = !scrollable || (forward ? step.track.scrollLeft >= maxScroll : step.track.scrollLeft <= 0);
        });
      }

      // Mirrors Shopify's own money formatting so the builder total reads
      // exactly like every other price on the storefront and in the cart.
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

      /* ----- step transitions ----- */

      open(index) {
        this.steps.forEach((step) => {
          const isOpen = step.index === index;
          if (step.panel) step.panel.hidden = !isOpen;
          step.toggle?.setAttribute('aria-expanded', String(isOpen));
          if (isOpen) this.clearError(step);
        });
      }

      // A change in one step can never leave a later step "completed".
      invalidateFrom(index) {
        this.steps.forEach((step) => {
          if (step.index >= index) step.completed = false;
        });
      }

      showError(step, message) {
        if (!step.errorEl || !message) return;
        step.errorEl.textContent = message;
        step.errorEl.hidden = false;
      }

      clearError(step) {
        if (!step.errorEl) return;
        step.errorEl.hidden = true;
        step.errorEl.textContent = '';
        step.textInput?.removeAttribute('aria-invalid');
      }

      /* ----- events ----- */

      handleClick = (event) => {
        const target = (selector) => event.target.closest(selector);

        const toggle = target('[data-dress-toggle]');
        if (toggle) return this.onToggle(this.stepFor(toggle));

        const edit = target('[data-dress-edit]');
        if (edit) return this.onEdit(this.stepFor(edit));

        const pick = target('[data-dress-pick]');
        if (pick) return this.onPick(this.cardFor(pick));

        const match = target('[data-dress-match]');
        if (match) return this.onMatch(this.stepFor(match));

        const option = target('[data-dress-option]');
        if (option) return this.onOption(this.cardFor(option), option);

        const quantity = target('[data-dress-quantity-change]');
        if (quantity) return this.onQuantity(this.cardFor(quantity), Number(quantity.dataset.dressQuantityChange));

        const slot = target('[data-dress-slot]');
        if (slot) return this.onSlot(this.stepFor(slot), Number(slot.dataset.dressSlot));

        const slotOption = target('[data-dress-slot-option]');
        if (slotOption) return this.onSlotOption(this.stepFor(slotOption), slotOption);

        const arrow = target('[data-dress-scroll]');
        if (arrow) return this.onScrollButton(this.stepFor(arrow), Number(arrow.dataset.dressScroll));

        const save = target('[data-dress-save]');
        if (save) return this.onSave(this.stepFor(save));

        const checkout = target('[data-dress-checkout]');
        if (checkout) return this.onCheckout(checkout);
      };

      handleChange = (event) => {
        const select = event.target.closest('[data-dress-option-select]');
        if (select) this.onOption(this.cardFor(select), select);
      };

      handleInput = (event) => {
        if (!event.target.matches('[data-dress-text]')) return;
        const step = this.stepFor(event.target);
        this.invalidateFrom(step.index);
        this.clearError(step);
        this.render();
      };

      // Enter in the name field does what the button beside it does.
      handleKeydown = (event) => {
        if (event.key !== 'Enter' || !event.target.matches('[data-dress-text]')) return;
        const step = this.stepFor(event.target);
        if (!step.matchButton) return;
        event.preventDefault();
        this.onMatch(step);
      };

      // How many cards fit changes with the viewport, and with it whether the
      // arrows have anywhere left to go.
      handleResize = () => this.steps.forEach((step) => this.renderArrows(step));

      handleBlockSelect = (event) => {
        const step = this.stepFor(event.target);
        if (step) {
          DressUpSteps.editedBlock = step.el.dataset.blockId;
          this.open(step.index);
          this.render();
        }
      };

      stepFor(element) {
        const el = element.closest('[data-dress-step]');
        return this.steps.find((step) => step.el === el);
      }

      cardFor(element) {
        const step = this.stepFor(element);
        const el = element.closest('[data-dress-card]');
        return step.cards.find((card) => card.el === el);
      }

      onToggle(step) {
        if (step.toggle.getAttribute('aria-expanded') === 'true') return;
        if (!this.canOpen(step.index)) return this.showError(step, this.dataset.lockedMessage);

        step.completed = false;
        this.open(step.index);
        this.render();
      }

      onEdit(step) {
        this.onToggle(step);
        step.toggle.focus();
      }

      onPick(card) {
        const step = card.step;

        if (card.selected) {
          card.selected = false;
        } else {
          const selected = this.selectionsFor(step);
          if (step.max === 1) {
            selected.forEach((other) => (other.selected = false));
          } else if (selected.length >= step.max) {
            return this.showError(step, (this.dataset.limitMessage || '').replace('{max}', step.max));
          }
          card.selected = true;
          card.order = ++this.pickCounter;
          card.quantity = card.quantity || 1;
        }

        this.syncSlots(step);
        this.clearError(step);
        this.invalidateFrom(step.index);
        this.render();
      }

      // Every unit of a picked letter has a tile of its own, whether the
      // letters came from Match letters or were picked by hand and raised with
      // the quantity stepper. Dropping a card, or lowering its quantity, drops
      // its last tiles; a new pick, or a raised quantity, adds tiles at the end
      // in the card's own colour.
      syncSlots(step) {
        if (!step.nameEl) return;

        const used = new Map();
        step.slots = step.slots.filter((slot) => {
          used.set(slot.card, (used.get(slot.card) || 0) + 1);
          return slot.card.selected && used.get(slot.card) <= slot.card.quantity;
        });

        this.selectionsFor(step).forEach((card) => {
          if (!this.letterFor(card)) return;
          for (let count = used.get(card) || 0; count < card.quantity; count++) {
            const slot = { card, selectedOptions: card.selectedOptions.slice() };
            step.slots.push(slot);
            if (count > 0) step.activeSlot = slot;
          }
        });
        if (!step.slots.includes(step.activeSlot)) step.activeSlot = step.slots[0] || null;
      }

      // The letter a card stands for, from the product's one-character tag.
      // Anything else, such as a collar, has no such tag and no letter.
      letterFor(card) {
        return card.el.dataset.letter ? this.normalizeLetter(card.el.dataset.letter) : '';
      }

      // Accents fold onto their base letter, so "Zoé" finds the E charm.
      normalizeLetter(char) {
        return char.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();
      }

      // Replaces the step's picks with one card per letter of the typed name,
      // in the name's order. A repeated letter raises that card's quantity
      // rather than taking a second pick, so "Bella" is four picks with two Ls.
      // Each letter of the name also gets a slot of its own, so the two Ls can
      // wear different colours. A slot starts in the colour its card shows, or
      // keeps its colour when the same letter sits in the same place as before.
      onMatch(step) {
        const text = this.textFor(step);
        if (!text) {
          step.textInput.setAttribute('aria-invalid', 'true');
          step.textInput.focus();
          return;
        }

        const cardsByLetter = new Map();
        step.cards.forEach((card) => {
          const letter = this.letterFor(card);
          if (letter && !card.pickButton?.disabled && !cardsByLetter.has(letter)) cardsByLetter.set(letter, card);
        });

        const counts = new Map();
        const slots = [];
        const missing = [];
        Array.from(text).forEach((char) => {
          if (!/[\p{L}\p{N}]/u.test(char)) return;
          const letter = this.normalizeLetter(char);
          const card = cardsByLetter.get(letter);
          if (!card) {
            if (!missing.includes(char.toUpperCase())) missing.push(char.toUpperCase());
            return;
          }
          counts.set(card, (counts.get(card) || 0) + 1);
          const previous = step.slots[slots.length];
          const options = previous?.card === card ? previous.selectedOptions : card.selectedOptions;
          slots.push({ card, selectedOptions: options.slice() });
        });

        if (counts.size > step.max) {
          return this.showError(step, (this.dataset.limitMessage || '').replace('{max}', step.max));
        }

        step.cards.forEach((card) => (card.selected = false));
        counts.forEach((quantity, card) => {
          card.selected = true;
          card.order = ++this.pickCounter;
          card.quantity = quantity;
        });
        step.slots = slots;
        step.activeSlot = slots[0] || null;

        this.clearError(step);
        this.invalidateFrom(step.index);
        if (missing.length) {
          this.showError(step, (this.dataset.missingLettersMessage || '').replace('{letters}', missing.join(', ')));
        }
        this.render();
      }

      // Choosing an option keeps the card on a real variant: if the combination
      // the customer built does not exist, the rest of the options move to the
      // first variant that does carry the value they just picked.
      // On the card it sets every letter of the name that card stands for, so
      // one tap still recolours both Ls; the name's tiles set them one by one.
      onOption(card, control) {
        if (!card) return;
        const index = Number(control.dataset.optionIndex);
        const value = control.dataset.value ?? control.value;

        card.selectedOptions = this.resolveOptions(card, card.selectedOptions, index, value);
        card.step.slots.forEach((slot) => {
          if (slot.card === card) slot.selectedOptions = this.resolveOptions(card, slot.selectedOptions, index, value);
        });
        this.showVariantImage(card);
        this.clearError(card.step);
        this.invalidateFrom(card.step.index);
        this.render();
      }

      resolveOptions(card, current, index, value) {
        const next = current.slice();
        next[index] = value;

        const exact = card.variants.find((variant) => next.every((option, i) => variant.options[i] === option));
        if (!exact || !exact.available) {
          const fallback =
            card.variants.find((variant) => variant.available && variant.options[index] === value) ||
            card.variants.find((variant) => variant.options[index] === value);
          if (fallback) next.splice(0, next.length, ...fallback.options);
        }
        return next;
      }

      onSlot(step, position) {
        step.activeSlot = step.slots[position] || null;
        this.render();
      }

      onSlotOption(step, control) {
        const slot = step.activeSlot;
        if (!slot) return;
        slot.selectedOptions = this.resolveOptions(
          slot.card,
          slot.selectedOptions,
          Number(control.dataset.optionIndex),
          control.dataset.value
        );
        this.clearError(step);
        this.invalidateFrom(step.index);
        this.render();
      }

      // Only an option change can move a card onto another variant, so the
      // image swap lives here. Until a customer picks something, the card keeps
      // the product's own featured image, with the responsive srcset Liquid
      // rendered for it.
      showVariantImage(card) {
        const image = this.variantFor(card)?.image || card.defaultImage;
        if (!card.imageEl || !image || image === card.image) return;

        card.image = image;
        card.imageEl.removeAttribute('srcset');
        card.imageEl.src = image;
      }

      onQuantity(card, change) {
        card.quantity = Math.max(1, card.quantity + change);
        this.syncSlots(card.step);
        this.invalidateFrom(card.step.index);
        this.render();
      }

      // Move to the next page boundary rather than by a fixed distance. The
      // last page is short whenever the cards do not divide evenly, so a plain
      // scrollBy would step back from it by a full page and skip one.
      onScrollButton(step, direction) {
        const card = step.track?.querySelector('[data-dress-card]');
        if (!card) return;

        const gap = parseFloat(getComputedStyle(step.track).columnGap) || 0;
        const stride = card.offsetWidth + gap;
        const page = stride * Math.max(1, Math.round(step.track.clientWidth / stride));
        const from = step.track.scrollLeft;
        const target = direction > 0 ? Math.ceil((from + 1) / page) : Math.floor((from - 1) / page);

        step.track.scrollTo({ left: Math.max(0, target) * page, behavior: 'smooth' });
      }

      onSave(step) {
        if (!this.isValid(step)) {
          // Point at whatever is actually missing rather than just refusing.
          if (!this.selectionsFor(step).length) {
            step.el.querySelector('[data-dress-pick]:not(:disabled)')?.focus();
          } else if (step.textInput && !this.textFor(step)) {
            step.textInput.setAttribute('aria-invalid', 'true');
            step.textInput.focus();
          }
          return this.showError(step, this.dataset.errorMessage);
        }

        this.clearError(step);
        step.completed = true;

        const next = this.steps[step.index + 1];
        if (next) {
          this.open(next.index);
          next.toggle.focus();
        } else {
          this.open(-1);
        }
        this.render();
      }

      /* ----- add to cart ----- */

      buildItems() {
        return this.steps.reduce((items, step) => {
          if (!this.isConfirmed(step)) return items;

          const properties = {};
          const text = this.textFor(step);
          if (text && step.textInput?.dataset.property) properties[step.textInput.dataset.property] = text;
          const spelled = this.spelledName(step);
          if (spelled) properties[this.dataset.letterLayoutProperty || 'Letter colours'] = spelled;

          // Every variant picked is its own cart line, with its own quantity.
          this.selectionsFor(step).forEach((card) => {
            this.linesFor(card).forEach((line) => {
              items.push({
                id: line.variant.id,
                quantity: line.quantity,
                ...(Object.keys(properties).length ? { properties } : {}),
              });
            });
          });
          return items;
        }, []);
      }

      // Cart lines say which colours a letter comes in, not where each one sits
      // in the name. That only matters once the same letter wears two colours,
      // so only then does the order spell the name out letter by letter.
      spelledName(step) {
        const first = new Map();
        const mixed = step.slots.some((slot) => {
          const id = this.variantFor(slot.card, slot.selectedOptions)?.id;
          if (!first.has(slot.card)) first.set(slot.card, id);
          return first.get(slot.card) !== id;
        });
        if (!mixed) return '';

        return step.slots
          .map((slot) => {
            const variant = this.variantFor(slot.card, slot.selectedOptions);
            const options = (variant?.options || []).filter((value) => value && value !== 'Default Title');
            return [this.letterFor(slot.card), ...options].join(' ');
          })
          .join(' · ');
      }

      async onCheckout(button) {
        const step = this.stepFor(button);
        const incomplete = this.steps.find((item) => item.required && !this.isConfirmed(item));
        if (incomplete) {
          this.open(incomplete.index);
          this.render();
          return this.showError(incomplete, this.dataset.errorMessage);
        }

        const items = this.buildItems();
        if (!items.length) return this.showError(step, this.dataset.errorMessage);

        const cart = document.querySelector('cart-drawer');
        const body = { items };
        if (cart) {
          body.sections = cart.getSectionsToRender().map((section) => section.id);
          body.sections_url = window.location.pathname;
          cart.setActiveElement?.(document.activeElement);
        }

        this.setLoading(button, true);
        this.clearError(step);

        try {
          const config =
            typeof fetchConfig === 'function'
              ? fetchConfig('javascript')
              : { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/javascript' } };

          const response = await fetch(this.dataset.cartAddUrl, { ...config, body: JSON.stringify(body) });
          const data = await response.json();

          if (data.status) throw new Error(data.description || data.message);

          if (typeof publish === 'function' && typeof PUB_SUB_EVENTS !== 'undefined') {
            publish(PUB_SUB_EVENTS.cartUpdate, { source: 'dress-up-steps', cartData: data });
          }

          // Fall back to the cart page when the theme has no drawer.
          if (cart && data.sections) {
            cart.renderContents(data);
          } else {
            window.location.href = this.dataset.cartUrl;
          }
        } catch (error) {
          this.showError(step, error.message || this.dataset.errorMessage);
        } finally {
          this.setLoading(button, false);
          this.render();
        }
      }

      setLoading(button, isLoading) {
        button.classList.toggle('is-loading', isLoading);
        button.disabled = isLoading;
        button.querySelector('[data-dress-spinner]').hidden = !isLoading;
      }
    },
  );
}
