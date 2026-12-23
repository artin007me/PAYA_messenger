'use strict';

const bulkForm = document.getElementById('file-bulk-form');
if (bulkForm) {
    const choices = [...bulkForm.elements].filter(control => control.name === 'ids[]');
    const pageChoice = bulkForm.querySelector('[data-select-page]');
    const selectAll = pageChoice.querySelector('input');
    const bulkAction = bulkForm.querySelector('[data-bulk-submit]');
    const selectionCount = bulkAction.querySelector('[data-selection-count]');
    const formatter = new Intl.NumberFormat('fa-IR');

    function refreshSelection() {
        const count = choices.filter(choice => choice.checked).length;
        selectAll.checked = count === choices.length;
        selectAll.indeterminate = count > 0 && count < choices.length;
        bulkAction.hidden = count === 0;
        selectionCount.textContent = count ? formatter.format(count) + ' فایل انتخاب شده' : '';
    }

    pageChoice.hidden = false;
    selectAll.addEventListener('change', () => {
        for (const choice of choices) choice.checked = selectAll.checked;
        refreshSelection();
    });
    for (const choice of choices) choice.addEventListener('change', refreshSelection);
    window.addEventListener('pageshow', refreshSelection);
    refreshSelection();
}
