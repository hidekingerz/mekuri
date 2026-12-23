import type { PDFDocumentProxy } from "pdfjs-dist";
import { useCallback, useEffect, useRef, useState } from "react";
import { openPdfFile } from "../api/pdfFile";
import { errorToString } from "../utils/errorToString";
import { closePdf, hasReadFailure, renderPageToDataUrl } from "../utils/pdf";

type PdfLoaderResult = {
  pageCount: number;
  pageNames: string[];
  loading: boolean;
  error: string | null;
  getPageDataUrl: (pageIndex: number) => Promise<string>;
};

export function usePdfLoader(pdfPath: string | null): PdfLoaderResult {
  const [pageCount, setPageCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 下の状態がどのファイルのものか（ファイルが変わった直後の描画では、まだ前のファイルの状態が残る）
  const [loadedPath, setLoadedPath] = useState<string | null>(null);
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  // 読めなくなった文書の開き直し（見開きの 2 ページが同時に頼んでも、開くのは 1 回）
  const reopeningRef = useRef<Promise<PDFDocumentProxy> | null>(null);
  // getPageDataUrl を作り直さずに、いまのパスを読むための控え
  const pathRef = useRef(pdfPath);
  pathRef.current = pdfPath;

  useEffect(() => {
    // PDF を開いていないあいだは印を消す。そうしないと、アーカイブを挟んで同じ PDF に戻ったとき、
    // 破棄した前の文書の状態（ページ数など）を「読み込み済み」として 1 回描いてしまう
    if (!pdfPath) {
      setLoadedPath(null);
      return;
    }

    let cancelled = false;
    setLoadedPath(pdfPath);
    setLoading(true);
    setError(null);
    setPageCount(0);

    async function load() {
      try {
        const doc = await openPdfFile(pdfPath as string);
        if (cancelled) {
          void closePdf(doc);
          return;
        }

        pdfDocRef.current = doc;
        setPageCount(doc.numPages);
      } catch (err) {
        if (!cancelled) {
          setError(errorToString(err));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    load();
    return () => {
      cancelled = true;
      reopeningRef.current = null;
      if (pdfDocRef.current) {
        void closePdf(pdfDocRef.current);
        pdfDocRef.current = null;
      }
    };
  }, [pdfPath]);

  const getPageDataUrl = useCallback(async (pageIndex: number): Promise<string> => {
    let doc = pdfDocRef.current;
    const path = pathRef.current;
    if (!doc || !path) {
      throw new Error("PDF document not loaded");
    }
    // 表示に要る範囲はそのつどファイルから読む。読めなくなって破棄した文書は、次に頼まれたとき
    // （「再読み込み」）に開き直す。ファイルがまた読めるようになっていれば、続きを表示できる
    if (hasReadFailure(doc)) {
      const stale = doc;
      reopeningRef.current ??= openPdfFile(path);
      const reopening = reopeningRef.current;
      try {
        doc = await reopening;
      } finally {
        if (reopeningRef.current === reopening) reopeningRef.current = null;
      }
      if (pdfDocRef.current === stale) {
        pdfDocRef.current = doc;
        // 読めなかったあいだにファイルが書き換わっていれば、ページ数も変わる
        setPageCount(doc.numPages);
      } else if (pdfDocRef.current !== doc) {
        // 開き直すあいだに別のファイルへ移った
        void closePdf(doc);
        throw new Error("PDF document not loaded");
      }
    }
    // PDF.js pages are 1-indexed
    return renderPageToDataUrl(doc, pageIndex + 1);
  }, []);

  if (pdfPath !== null && loadedPath !== pdfPath) {
    return { pageCount: 0, pageNames: [], loading: true, error: null, getPageDataUrl };
  }

  const pageNames = Array.from({ length: pageCount }, (_, i) => `${i + 1} ページ`);

  return { pageCount, pageNames, loading, error, getPageDataUrl };
}
