// SPDX-License-Identifier: GPL-3.0-or-later

export interface EditorFeatures {
  /** Enable equation numbers in editing and typeset output. Defaults to true. */
  equationNumbering?: boolean;
  /** 'default' restricts typesetting to New Computer Modern. Defaults to 'all'. */
  mathFonts?: 'default' | 'all';
}

export interface FrameOptions {
  /** Set by the host when creating an editor or renderer. */
  features?: EditorFeatures;
  /** Directory of the SDK pages on the host's origin. Defaults to ./assets/. */
  baseUrl?: string | URL;
  /** Fixed for the lifetime of this frame. */
  locale?: 'en' | 'zh-CN';
  /** Maximum time to load the page and initialize the editor. Defaults to 30000. */
  timeoutMs?: number;
  /** Cancels a pending mount. Use dispose() after mounting. */
  signal?: AbortSignal;
}

export interface FrameHandle {
  readonly version: 1;
  readonly frame: HTMLIFrameElement;
  /** Reject outstanding SDK calls and remove the frame. Safe to call twice. */
  dispose(): void;
}

export interface PrintLayout {
  widthPt: number;
  /** Omit this property to fit the content to a single sheet. */
  heightPt?: number;
}

/** For standard paper, set the editor width to the paper width less both
 * margins, converted to points. The snapshot includes the full sheet. */
export type DocumentLayout = PrintLayout | {
  paper: 'a4' | 'letter';
  landscape: boolean;
  /** Margin on each edge, from 5 to 40 millimeters. */
  marginMm: number;
  pageNumbers: boolean;
};

/** A fixed, script-free drawing of one sheet. Dimensions are in points. */
export interface DrawingPage { widthPt: number; heightPt: number; svg: string }
export interface PaperSnapshot {
  widthPt: number;
  heightPt: number;
  contentWidthPt: number;
  contentHeightPt: number;
  /** One standalone SVG per page, in reading order. */
  pages: DrawingPage[];
  /** Embeds the same SVG pages. Use this HTML as the input to PDF printing. */
  html: string;
}

export interface PrintOptions {
  invalidFormula?: 'error' | 'literal';
  equationNumberOffset?: number;
  lineSpacing?: number;
  textColor?: string;
  background?: 'white' | 'transparent';
  paragraphSpacing?: 'document' | 'compact';
}

export interface Editor extends FrameHandle {
  load(nativeJson: string): void;
  save(): string;
  markSaved(snapshot: string): void;
  isDirty(): boolean;
  setWidth(points: number): void;
  /** Wait for the visible editor to settle. Portable pages are built on demand. */
  settle(): Promise<void>;
  /** Copy the mounted layout when its measure and settings match. Changing
   * only the page height paginates the existing column. A different text
   * width, style or numbering can require a new layout. */
  exportLayout(layout?: PrintLayout, options?: PrintOptions): Promise<PaperSnapshot>;
  print(layout: PrintLayout, options?: PrintOptions): Promise<string>;
}

export interface FormulaOptions {
  mathFont?: MathFont;
  display?: boolean;
  numbered?: boolean;
}

export interface FormulaEditor extends Editor {
  latex(source: string, options?: FormulaOptions): void;
  content(): { source: string; display: boolean; numbered: boolean; mathFont?: MathFont };
  setMathFont(font: MathFont): void;
  markSaved(snapshot?: string): void;
  commit(): void;
  focus(): void;
}

export interface RenderedFormula {
  readonly source: string;
  readonly display: boolean;
  readonly firstNumber: number;
  readonly containerWidthPx: number;
  readonly mathFont: string;
}

export interface LiveDocumentLayout {
  readonly root: HTMLElement;
  readonly formulas: ReadonlyMap<HTMLElement, RenderedFormula>;
  readonly equationNumberCount: number;
  readonly document: string;
  readonly latex: string;
}

export interface DocumentEditor extends Editor {
  exportLayout(layout?: DocumentLayout, options?: PrintOptions): Promise<PaperSnapshot>;
  print(layout: DocumentLayout, options?: PrintOptions): Promise<string>;
  text(paragraph: string): void;
  insertFormula(source: string, display?: boolean): void;
  exportLatex(): string;
  setEquationNumberOffset(offset: number | null): void;
  /** Read the editor's live DOM inside this callback, using each element's ownerDocument. */
  captureLayout<T>(capture: (layout: LiveDocumentLayout) => T | Promise<T>): Promise<T>;
}

export type FormulaInput = { nativeJson: string } | ({ latex: string } & FormulaOptions);

export interface RenderedPrintLayout {
  readonly root: HTMLElement;
  readonly page: HTMLElement;
  readonly widthPt: number;
  readonly heightPt: number;
  readonly formulas: readonly {
    element: HTMLElement;
    source: string;
    typesetSource: string;
    firstNumber: number;
  }[];
}

export interface PrintRenderer extends FrameHandle {
  formulaLayout(input: FormulaInput, layout: PrintLayout, options?: PrintOptions): Promise<PaperSnapshot>;
  documentLayout(nativeJson: string, layout: DocumentLayout, options?: PrintOptions): Promise<PaperSnapshot>;
  formula(input: FormulaInput, layout: PrintLayout, options?: PrintOptions): Promise<string>;
  document(nativeJson: string, layout: DocumentLayout, options?: PrintOptions): Promise<string>;
  /** The print iframe and its DOM are released when the callback finishes. */
  captureDocument<T>(nativeJson: string, layout: DocumentLayout, options: PrintOptions,
    capture: (view: RenderedPrintLayout) => T | Promise<T>): Promise<T>;
}

export interface SvgRequest {
  mathFont?: MathFont;
  latex: string;
  fontSizePt: number;
  display?: boolean;
  color?: string;
  /** Require self-contained outlines, with an optional six-digit hex color. */
  outlineOnly?: boolean;
}

export interface SvgResult {
  svg: string;
  widthPt: number;
  heightPt: number;
  /** Distance in points from the baseline to the bottom of the SVG. */
  depthPt: number;
}

export interface SvgRenderer extends FrameHandle {
  formula(input: SvgRequest): Promise<SvgResult>;
}

export function mountDocumentEditor(container: HTMLElement, options?: FrameOptions): Promise<DocumentEditor>;
export function mountFormulaEditor(container: HTMLElement, options?: FrameOptions): Promise<FormulaEditor>;
export function createPrintRenderer(options?: FrameOptions): Promise<PrintRenderer>;
export function createSvgRenderer(options?: FrameOptions): Promise<SvgRenderer>;

export type MathFont = 'mathjax-newcm' | 'mathjax-asana' | 'mathjax-bonum' | 'mathjax-dejavu' | 'mathjax-dinish' | 'mathjax-fira' | 'mathjax-lete' | 'mathjax-modern' | 'mathjax-noto' | 'mathjax-pagella' | 'mathjax-schola' | 'mathjax-stix2' | 'mathjax-termes' | 'mathjax-tex';
/** Block height is measured from content and padding. Only width is authored. */
export interface BlockStyle {
  layoutWidthPt:number;
  fontSize:number;
  bodyFont:string;
  mathFont:MathFont;
  mathFontSize:number|null;
  paddingPt:number;
  lineSpacing:number;
  color:string;
  fillColor:string;
  borderColor:string;
  borderWidthPt:number;
  equationNumberOffset:number|null;
}
export interface BlockContext {
  blockId?:string;
  host?:string;
  objectKind?:string;
  /** Host-owned JSON. The SDK copies it and never treats its keys as layout properties. */
  metadata?:Record<string,unknown>;
}
export type BlockSource=Partial<BlockStyle>&BlockContext&{
  document?:string|null;latex?:string;kind?:'document';version?:1;equationNumberPending?:boolean;
};

/** Coordinates are in points relative to the unpadded content area. */
export interface BlockVectorBox {x:number;y:number;width:number;height:number}
export interface BlockVectorSvg extends BlockVectorBox {kind:'svg';svg:string}
export interface BlockVectorRect extends BlockVectorBox {kind:'rect';color:string}
/** For text y is the alphabetic baseline. For rectangles and formulas it is the top edge.
 * Position each item at its own x. Justified spacing can be a gap between items. */
export interface BlockVectorText extends BlockVectorBox {
  kind:'text';text:string;color:string;fontFamily:string;fontSize:number;
  fontWeight:number;fontStyle:string;direction:'ltr'|'rtl';
}
export type BlockVectorItem=BlockVectorRect|BlockVectorText|BlockVectorSvg;
export interface BlockVectorScene {widthPt:number;heightPt:number;items:BlockVectorItem[]}


export interface BlockSnapshot extends BlockStyle, BlockContext {
  version: 1;
  kind: 'document';
  /** Native .vulgar document, without the surrounding block style. */
  document: string;
}
export interface BlockLayout extends BlockSnapshot {
  widthPt: number;
  heightPt: number;
  contentHeightPt: number;
  latex: string;
  equationNumberCount: number;
}
export interface RenderedBlock extends BlockLayout { html: string }
export type DrawnBlock = RenderedBlock & PaperSnapshot & { svg: string };
export interface VectorBlock extends BlockLayout { vectorScene: BlockVectorScene }
export interface BlockPreviewFrame {
  /** Visible outer height including padding, from 1 to 14400 points. */
  heightPt: number;
  verticalAlign?: 'top' | 'middle' | 'bottom';
}
export interface BlockEditor extends DocumentEditor {
  /** Accepts a saved block string or native .vulgar JSON. */
  load(json: string): void;
  /** Includes the frame and typography. Use saveBlock().document for .vulgar. */
  save(): string;
  loadBlock(block: BlockSource): void;
  saveBlock(): BlockSnapshot;
  setStyle(patch: Partial<BlockStyle>): void;
  getStyle(): BlockStyle;
  /** Crop only the live preview. Pass null to restore the automatic height. */
  setPreviewFrame(frame: BlockPreviewFrame | null): void;
  /** Subscribe to user edits only. Returns an unsubscribe function. */
  onStyleChange(listener: (style: BlockStyle) => void): () => void;
  setFontCatalog(fonts: readonly string[]): void;
  /** Block saving and rendering until setEquationNumberOffset resolves the current request. */
  setEquationNumberPending(pending: boolean, message?: string): void;
  measureEquationNumberCount(): Promise<number>;
  /** Fit one sheet to the block's current content height and padding. */
  exportLayout(): Promise<DrawnBlock>;
  exportLayout(layout: DocumentLayout, options?: PrintOptions): Promise<PaperSnapshot>;
  exportBlock(): Promise<RenderedBlock>;
  exportVectorBlock(): Promise<VectorBlock>;
}
export interface BlockRenderer extends FrameHandle {
  render(block: BlockSource): Promise<RenderedBlock>;
  renderLayout(block: BlockSource): Promise<DrawnBlock>;
  renderVector(block: BlockSource): Promise<VectorBlock>;
  measureEquationNumberCount(block: BlockSource): Promise<number>;
}
export function mountBlockEditor(container: HTMLElement, options?: FrameOptions): Promise<BlockEditor>;
export function createBlockRenderer(options?: FrameOptions): Promise<BlockRenderer>;
