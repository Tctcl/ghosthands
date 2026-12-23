/* Timeline replay controls for the read-only run page. One small same-origin script. */
(function () {
  var root = document.querySelector("[data-timeline]");
  if (!root) return;
  var items = Array.prototype.slice.call(root.querySelectorAll("[data-event-index]"));
  var markers = Array.prototype.slice.call(document.querySelectorAll("[data-lane-event]"));
  var status = document.querySelector("[data-replay-status]");
  var speedButtons = Array.prototype.slice.call(document.querySelectorAll("[data-speed]"));
  var playButton = document.querySelector("[data-action='play']");
  var pauseButton = document.querySelector("[data-action='pause']");
  var reduceMotion = false;
  try {
    reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    reduceMotion = false;
  }
  var events = items.map(function (item) {
    return { el: item, t: Number(item.getAttribute("data-t") || "0") };
  });
  var speed = 1;
  var playing = false;
  var simTime = 0;
  var lastFrame = 0;
  var raf = 0;

  function formatTime(seconds) {
    var whole = Math.max(0, Math.floor(seconds));
    var minutes = Math.floor(whole / 60);
    var rest = whole % 60;
    return minutes + ":" + (rest < 10 ? "0" : "") + rest;
  }

  function render() {
    var currentIndex = -1;
    for (var i = 0; i < events.length; i += 1) {
      if (events[i].t <= simTime) currentIndex = i;
    }
    for (var j = 0; j < events.length; j += 1) {
      var el = events[j].el;
      el.classList.toggle("done", j < currentIndex);
      el.classList.toggle("current", j === currentIndex);
      el.removeAttribute("aria-current");
      if (j === currentIndex) el.setAttribute("aria-current", "step");
    }
    for (var k = 0; k < markers.length; k += 1) {
      var marker = markers[k];
      var t = Number(marker.getAttribute("data-lane-t") || "0");
      marker.classList.toggle("done", t <= simTime);
    }
    if (status) {
      var maxT = events.length > 0 ? events[events.length - 1].t : 0;
      status.textContent =
        "At " + formatTime(Math.min(simTime, maxT)) + " of " + formatTime(maxT) + " at " + speed + "x.";
    }
    if (playing && currentIndex >= 0) {
      var current = events[currentIndex].el;
      if (current.scrollIntoView) {
        current.scrollIntoView({
          block: "nearest",
          behavior: reduceMotion ? "auto" : "smooth",
        });
      }
    }
  }

  function stop() {
    playing = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function tick(time) {
    if (!playing) return;
    if (!lastFrame) lastFrame = time;
    var delta = (time - lastFrame) / 1000;
    lastFrame = time;
    var maxT = events.length > 0 ? events[events.length - 1].t : 0;
    simTime += delta * speed;
    if (simTime >= maxT) {
      simTime = maxT;
      render();
      stop();
      return;
    }
    render();
    raf = requestAnimationFrame(tick);
  }

  function play() {
    if (events.length === 0) return;
    var maxT = events[events.length - 1].t;
    if (simTime >= maxT) simTime = 0;
    if (playing) return;
    playing = true;
    lastFrame = 0;
    render();
    raf = requestAnimationFrame(tick);
  }

  function pause() {
    stop();
    render();
  }

  function setSpeed(value) {
    speed = value;
    for (var i = 0; i < speedButtons.length; i += 1) {
      speedButtons[i].setAttribute(
        "aria-pressed",
        Number(speedButtons[i].getAttribute("data-speed")) === speed ? "true" : "false",
      );
    }
    render();
  }

  if (playButton) playButton.addEventListener("click", play);
  if (pauseButton) pauseButton.addEventListener("click", pause);
  speedButtons.forEach(function (button) {
    button.addEventListener("click", function () {
      setSpeed(Number(button.getAttribute("data-speed") || "1"));
    });
  });
  setSpeed(1);
})();
