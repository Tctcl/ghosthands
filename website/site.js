(function () {
  "use strict";

  var root = document.documentElement;
  root.classList.remove("no-js");
  root.classList.add("js");

  var themeKey = "ghosthands-theme";
  var themeToggle = document.querySelector("[data-theme-toggle]");
  var themeMeta = document.querySelector('meta[name="theme-color"]');

  function applyTheme(theme) {
    if (theme === "light") {
      root.setAttribute("data-theme", "light");
    } else {
      root.removeAttribute("data-theme");
    }
    if (themeToggle) {
      themeToggle.textContent = theme === "light" ? "Dark theme" : "Light theme";
    }
    if (themeMeta) {
      themeMeta.setAttribute("content", theme === "light" ? "#f6f5f1" : "#0f1115");
    }
  }

  var savedTheme = null;
  try {
    savedTheme = window.localStorage.getItem(themeKey);
  } catch {
    savedTheme = null;
  }
  applyTheme(savedTheme === "light" ? "light" : "dark");

  if (themeToggle) {
    themeToggle.addEventListener("click", function () {
      var nextTheme = root.getAttribute("data-theme") === "light" ? "dark" : "light";
      applyTheme(nextTheme);
      try {
        window.localStorage.setItem(themeKey, nextTheme);
      } catch {
        return;
      }
    });
  }

  var status = document.getElementById("copy-status");

  function announce(message) {
    if (!status) return;
    status.textContent = "";
    window.setTimeout(function () {
      status.textContent = message;
    }, 50);
  }

  function legacyCopy(text) {
    var area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    document.body.appendChild(area);
    area.select();
    var copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    document.body.removeChild(area);
    return copied;
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(
        function () {
          return true;
        },
        function () {
          return legacyCopy(text);
        }
      );
    }
    return Promise.resolve(legacyCopy(text));
  }

  document.querySelectorAll("[data-copy]").forEach(function (button) {
    button.addEventListener("click", function () {
      var target = document.getElementById(button.getAttribute("data-copy") || "");
      if (!target) return;
      var text = target.textContent || "";
      var original = button.getAttribute("data-label") || button.textContent || "Copy";
      button.setAttribute("data-label", original);

      copyText(text).then(function (copied) {
        button.textContent = copied ? "Copied" : "Copy failed";
        button.setAttribute("data-copied", copied ? "true" : "false");
        announce(copied ? "Command copied to clipboard." : "Could not copy the command. Select it and copy it by hand.");
        window.setTimeout(function () {
          button.textContent = original;
          button.removeAttribute("data-copied");
        }, 2000);
      });
    });
  });
})();
