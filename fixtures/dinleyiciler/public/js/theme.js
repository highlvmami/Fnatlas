(function () {
  function apply(t) {
    document.body.dataset.theme = t;
  }
  apply(localStorage.getItem('theme'));
})();
