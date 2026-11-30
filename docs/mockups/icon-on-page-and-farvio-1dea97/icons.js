// The hive's icon, Honeycomb, drawn on a 32 × 32 grid: the mark, and one accent piece.
//
// - In the header the bare mark sits on the page and takes its colors from tokens (--color-logo, --color-logo-accent),
//   so it follows the theme.
// - As the favicon and the notification image it sits on a tile: a rounded square with fixed colors, since neither
//   a browser's tab strip nor a macOS notification knows the hive's theme.
var HiveIcons = (function () {
  function hex(cx, cy, r) {
    var pts = [];
    for (var k = 0; k < 6; k++) {
      var a = ((-90 + 60 * k) * Math.PI) / 180;
      pts.push((cx + r * Math.cos(a)).toFixed(2) + "," + (cy + r * Math.sin(a)).toFixed(2));
    }
    return pts.join(" ");
  }

  function solid(c) {
    return ' style="fill:' + c + ";stroke:" + c + '"';
  }

  var VERSIONS = {
    a: {
      letter: "A",
      name: "Honeycomb",
      idea: "Three cells of a comb. The top one is in the accent, like the card that needs you.",
      draw: function (mark, accent) {
        var j = ' stroke-width="1.5" stroke-linejoin="round"';
        return (
          '<polygon points="' + hex(16, 9.63, 7) + '"' + j + solid(accent) + "/>" +
          '<polygon points="' + hex(8.64, 22.38, 7) + '"' + j + solid(mark) + "/>" +
          '<polygon points="' + hex(23.36, 22.38, 7) + '"' + j + solid(mark) + "/>"
        );
      },
    },
  };

  // The tile: the hive's accent orange, with a white mark and an ink accent cell.
  var TILES = {
    orange: { name: "Orange tile", bg: "#c2410c", mark: "#ffffff", accent: "#1b1b18" },
  };

  function version(v) {
    return VERSIONS[v] || VERSIONS.a;
  }

  // The header's copy: colors from tokens, so it follows the theme.
  function mark(v, cls) {
    return (
      '<svg class="' + (cls || "logo") + '" viewBox="0 0 32 32" aria-hidden="true" focusable="false">' +
      version(v).draw("var(--color-logo)", "var(--color-logo-accent)") +
      "</svg>"
    );
  }

  // The favicon and the notification image: the mark, a little smaller, on its tile.
  function tileSvg(v, t) {
    var tile = TILES[t] || TILES.orange;
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
      '<rect width="32" height="32" rx="7" fill="' + tile.bg + '"/>' +
      '<g transform="translate(3.5 3.5) scale(0.78125)">' + version(v).draw(tile.mark, tile.accent) + "</g></svg>"
    );
  }

  function tileUrl(v, t) {
    return "data:image/svg+xml," + encodeURIComponent(tileSvg(v, t));
  }

  function tile(v, t, cls) {
    return '<img class="' + (cls || "tile-img") + '" src="' + tileUrl(v, t) + '" alt="" />';
  }

  return { VERSIONS: VERSIONS, TILES: TILES, version: version, mark: mark, tile: tile, tileUrl: tileUrl };
})();
