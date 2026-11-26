// Speak, friend, and enter.
(function () {
  var music = document.currentScript.src.replace("assets/friend.js", "music.html");
  var heard = "";
  document.addEventListener("keydown", function (event) {
    if (event.key.length !== 1) return;
    heard = (heard + event.key.toLowerCase()).slice(-6);
    if (heard === "mellon") window.location.href = music;
  });
})();
