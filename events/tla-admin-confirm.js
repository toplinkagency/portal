(() => {
  "use strict";
  window.tlaConfirmWaitlist = (message, opener) => new Promise(resolve => {
    const dialog = document.createElement("dialog");
    dialog.className = "v52-manual-dialog";
    const form = document.createElement("form");
    form.method = "dialog";
    const title = document.createElement("h3");
    title.id = "confirm-waitlist-title";
    title.textContent = message;
    dialog.setAttribute("aria-labelledby", title.id);
    const footer = document.createElement("footer");
    for (const [value, label] of [["no", "Não"], ["yes", "Sim"]]) {
      const button = document.createElement("button");
      button.value = value;
      button.textContent = label;
      if (value === "no") { button.className = "secondary"; button.autofocus = true; }
      footer.append(button);
    }
    form.append(title, footer);
    dialog.append(form);
    document.body.append(dialog);
    dialog.addEventListener("close", () => {
      const accepted = dialog.returnValue === "yes";
      dialog.remove();
      if (opener.isConnected) opener.focus({preventScroll:true});
      resolve(accepted);
    }, {once:true});
    dialog.showModal();
  });
})();
