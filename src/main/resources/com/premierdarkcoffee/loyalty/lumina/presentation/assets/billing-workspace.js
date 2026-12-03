(() => {
  document.querySelector('[data-print-receipt]')?.addEventListener('click', () => window.print());
  for (const form of document.querySelectorAll('.transfer-form, .transfer-review form')) {
    const submit = form.querySelector('button[type="submit"]');
    const help = form.querySelector('[data-transfer-amount-help]');
    const hint = help?.textContent;
    function update() {
      const field = form.elements.namedItem('amount');
      if (field) {
        const match = /^(\d{1,8})(?:[.,](\d{1,2}))?$/.exec(field.value);
        const cents = match ? Number(match[1])*100 + Number((match[2]||'').padEnd(2,'0')) : 0;
        const limit = field.dataset.transferLimitLabel;
        let error = '';
        if (field.value && !cents) error = 'Escribe un importe mayor que cero.';
        else if (cents>Number(field.dataset.transferMaximum)) error = limit ? 'Puedes informar hasta '+limit+'.' : 'El importe supera el saldo disponible.';
        field.setCustomValidity(error);
        if (help && help.textContent !== (error || hint)) help.textContent = error || hint;
        if (error) field.setAttribute('aria-invalid','true');
        else field.removeAttribute('aria-invalid');
      }
      const reference = form.elements.namedItem('reference');
      if (reference) reference.setCustomValidity(reference.value && !reference.value.trim() ? 'Escribe la referencia de tu banco.' : '');
      const reason = form.elements.namedItem('reason');
      if (reason) reason.setCustomValidity(reason.value && reason.value.trim().length<5 ? 'Escribe un motivo de al menos cinco caracteres.' : '');
      submit.disabled = [...form.elements].some(control=>control.willValidate && !control.validity.valid);
    }
    form.addEventListener('input', update);
    form.addEventListener('change', update);
    window.addEventListener('pageshow', update);
    update();
  }
})();
