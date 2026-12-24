interface CachedSheets {
  tokensCss: string;
  primitivesCss: string;
  sheets: CSSStyleSheet[];
}

const sheetCache = new Map<string, CachedSheets>();

export function attachSlateShadowStyles(
  shadow: ShadowRoot,
  tokensCss: string,
  primitivesCss: string,
): void {
  if (typeof CSSStyleSheet === 'function' && 'adoptedStyleSheets' in shadow) {
    try {
      const key = `${tokensCss.length}:${primitivesCss.length}`;
      let entry = sheetCache.get(key);
      if (!entry || entry.tokensCss !== tokensCss || entry.primitivesCss !== primitivesCss) {
        const tokensSheet = new CSSStyleSheet();
        tokensSheet.replaceSync(tokensCss);
        const primitivesSheet = new CSSStyleSheet();
        primitivesSheet.replaceSync(primitivesCss);
        entry = { tokensCss, primitivesCss, sheets: [tokensSheet, primitivesSheet] };
        sheetCache.set(key, entry);
      }
      shadow.adoptedStyleSheets = entry.sheets;
      return;
    } catch {
      void 0;
    }
  }
  const tokensStyle = document.createElement('style');
  tokensStyle.textContent = tokensCss;
  const primitivesStyle = document.createElement('style');
  primitivesStyle.textContent = primitivesCss;
  shadow.appendChild(tokensStyle);
  shadow.appendChild(primitivesStyle);
}
