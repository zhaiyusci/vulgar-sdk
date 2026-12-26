// SPDX-License-Identifier: GPL-3.0-or-later
// Adapted from the Tormulaext WPF outline renderer.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Markup;
using System.Windows.Media;
using System.Xml;
using System.Xml.Linq;

namespace VulgarSdk
{
    // Coordinates are typographic points, relative to the unpadded content box.
    internal sealed class BlockVectorScene
    {
        public double widthPt { get; set; }
        public double heightPt { get; set; }
        public BlockVectorItem[] items { get; set; }
    }

    internal sealed class BlockVectorItem
    {
        public string kind { get; set; }
        public double x { get; set; }
        public double y { get; set; } // Alphabetic baseline for text, top for other items.
        public double width { get; set; }
        public double height { get; set; }
        public string text { get; set; }
        public string fontFamily { get; set; }
        public double fontSize { get; set; }
        public int fontWeight { get; set; }
        public string fontStyle { get; set; }
        public string direction { get; set; }
        public string color { get; set; }
        public string svg { get; set; }
    }

    internal static class SystemOutlineSvg
    {
        internal const int MaximumSvgChars = 10 * 1024 * 1024;
        private static readonly CultureInfo Invariant = CultureInfo.InvariantCulture;
        private static readonly XNamespace Svg = "http://www.w3.org/2000/svg";
        private static readonly XNamespace Xlink = "http://www.w3.org/1999/xlink";
        private static readonly HashSet<string> FormulaElements = new HashSet<string>(StringComparer.Ordinal)
        {
            "svg", "g", "path", "defs", "use", "rect", "line", "polygon", "polyline", "circle",
            "ellipse", "title", "desc", "clipPath", "symbol", "text"
        };
        private static readonly HashSet<string> FormulaAttributes = new HashSet<string>(StringComparer.Ordinal)
        {
            "id", "href", "x", "y", "x1", "y1", "x2", "y2", "width", "height", "viewBox", "preserveAspectRatio",
            "d", "points", "r", "cx", "cy", "rx", "ry", "transform", "overflow", "display", "visibility",
            "opacity", "color", "fill", "fill-opacity", "fill-rule", "stroke", "stroke-opacity", "stroke-width",
            "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset",
            "clip-path", "clip-rule", "clipPathUnits", "vector-effect"
        };
        private static readonly HashSet<string> TextAttributes = new HashSet<string>(StringComparer.Ordinal)
        {
            "font-family", "font-size", "font-weight", "font-style", "direction", "text-anchor",
            "textLength", "dx", "dy", "data-variant"
        };
        private static readonly HashSet<string> StyleProperties = new HashSet<string>(StringComparer.Ordinal)
        {
            "color", "fill", "fill-opacity", "stroke", "stroke-width", "stroke-opacity", "opacity", "overflow",
            "display", "visibility", "fill-rule", "stroke-linecap", "stroke-linejoin", "stroke-dasharray",
            "font-family", "font-size", "font-style", "font-weight", "direction", "text-anchor"
        };
        private static readonly Dictionary<string, string> GenericFonts = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            {"serif", "Times New Roman"}, {"sans-serif", "Arial"}, {"monospace", "Consolas"},
            {"system-ui", "Segoe UI"}, {"cursive", "Comic Sans MS"}, {"fantasy", "Impact"},
            {"ui-serif", "Georgia"}, {"ui-sans-serif", "Segoe UI"}, {"ui-monospace", "Consolas"}
        };
        private static readonly Lazy<HashSet<string>> SystemFontNames = new Lazy<HashSet<string>>(() =>
            new HashSet<string>(Fonts.SystemFontFamilies.SelectMany(font => font.FamilyNames.Values.Concat(new[] { font.Source })),
                StringComparer.OrdinalIgnoreCase));
        // Windows family matching in Chromium recognizes these GDI weight and width
        // descriptors when an exact family is unavailable.
        private static readonly Dictionary<string, int> NamedWeights = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase)
        {
            { "Thin", 100 }, { "ExtraLight", 200 }, { "UltraLight", 200 }, { "Light", 300 },
            { "Regular", 400 }, { "Medium", 500 }, { "DemiBold", 600 }, { "SemiBold", 600 },
            { "ExtraBold", 800 }, { "UltraBold", 800 }, { "Black", 900 }, { "Heavy", 900 }
        };
        private static readonly Dictionary<string, FontStretch> NamedStretches = new Dictionary<string, FontStretch>(StringComparer.OrdinalIgnoreCase)
        {
            // Chromium's FontDescription::SkiaFontStyle currently maps widths at
            // or below semi-condensed to the same Skia width on Windows.
            { "UltraCondensed", FontStretches.SemiCondensed }, { "ExtraCondensed", FontStretches.SemiCondensed },
            { "Condensed", FontStretches.SemiCondensed }, { "Narrow", FontStretches.SemiCondensed },
            { "SemiCondensed", FontStretches.SemiCondensed }, { "SemiExpanded", FontStretches.SemiExpanded },
            { "Expanded", FontStretches.Expanded }, { "ExtraExpanded", FontStretches.ExtraExpanded },
            { "UltraExpanded", FontStretches.UltraExpanded }
        };
        private static readonly XmlLanguage EnglishFontLanguage = XmlLanguage.GetLanguage("en-us");
        private static readonly Regex RgbColor = new Regex(@"\A#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?\z", RegexOptions.CultureInvariant);
        private static readonly Regex FormulaId = new Regex(@"\A[A-Za-z_][A-Za-z0-9_.:-]{0,127}\z", RegexOptions.CultureInvariant);
        private static readonly Regex FontLength = new Regex(@"\A([0-9]+(?:\.[0-9]+)?)(?:px)?\z", RegexOptions.CultureInvariant);
        private static readonly Regex FormulaPaint = new Regex(
            @"\A(?:#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|[a-z][a-z-]*|(?:rgba?|hsla?)\([0-9.,+/\s%e-]+\))\z",
            RegexOptions.CultureInvariant | RegexOptions.IgnoreCase);
        private static readonly Regex FormulaLength = new Regex(
            @"\A[-+]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:e[-+]?[0-9]+)?(?:px|pt|pc|cm|mm|in|em|ex|%)?\z",
            RegexOptions.CultureInvariant | RegexOptions.IgnoreCase);
        private static readonly Regex FormulaCoordinates = new Regex(@"\A[0-9,.\s+eE-]+\z", RegexOptions.CultureInvariant);
        private static readonly Regex FormulaTransform = new Regex(
            @"\A(?:(?:matrix|translate|scale|rotate|skewX|skewY)\s*\([0-9,.\s+eE-]+\)(?>[\s,]*))+\z",
            RegexOptions.CultureInvariant);
        private static readonly Regex FormulaPath = new Regex(@"\A[0-9,.\s+eEMmZzLlHhVvCcSsQqTtAa-]+\z", RegexOptions.CultureInvariant);
        private static readonly Regex FormulaKeywords = new Regex(@"\A[a-zA-Z-]+(?:\s+[a-zA-Z-]+)*\z", RegexOptions.CultureInvariant);

        internal static XElement Render(BlockVectorScene scene)
        {
            if (scene == null || !Dimension(scene.widthPt) || !Dimension(scene.heightPt) ||
                scene.items == null || scene.items.Length > 80000)
                throw new InvalidDataException("Invalid or oversized vector scene.");

            var output = new XElement(Svg + "svg", new XAttribute(XNamespace.Xmlns + "xlink", Xlink),
                new XAttribute("width", Number(scene.widthPt) + "pt"),
                new XAttribute("height", Number(scene.heightPt) + "pt"),
                new XAttribute("viewBox", "0 0 " + Number(scene.widthPt) + " " + Number(scene.heightPt)));
            long outputLength = 0;
            for (var index = 0; index < scene.items.Length; index++)
            {
                var item = scene.items[index];
                if (item == null || !Coordinate(item.x) || !Coordinate(item.y) ||
                    !Dimension(item.width) || !Dimension(item.height))
                    throw new InvalidDataException("Invalid vector item position or size.");
                XElement element;
                switch (item.kind)
                {
                    case "text": element = RenderText(item); break;
                    case "rect": element = RenderRect(item); break;
                    case "svg": element = RenderFormula(item, "formula" + index.ToString(Invariant) + "-"); break;
                    default: throw new InvalidDataException("Unsupported vector item kind.");
                }
                if (element == null) continue;
                outputLength += element.ToString(SaveOptions.DisableFormatting).Length;
                if (outputLength > MaximumSvgChars) throw new InvalidDataException("Block SVG exceeds the output size limit.");
                output.Add(element);
            }
            return output;
        }

        private static XElement RenderText(BlockVectorItem item)
        {
            if (!Dimension(item.fontSize) || item.fontSize > 400 || item.text == null || item.text.Length > 16000 ||
                item.text.Contains("\r") || item.text.Contains("\n"))
                throw new InvalidDataException("Invalid text layout.");
            var outline = GetOutline(item.text, item.fontFamily, item.fontSize, item.fontWeight,
                item.fontStyle, item.direction == "rtl");
            if (outline.Path == null)
            {
                if (HasVisibleCharacters(item.text)) throw new InvalidDataException("Windows could not outline this text. Try a different local font.");
                return null;
            }
            var element = PlaceOutline(outline, item.x, item.y, item.width);
            ApplyPaint(element, item.color);
            return element;
        }

        private static XElement RenderRect(BlockVectorItem item)
        {
            var rect = new XElement(Svg + "rect", new XAttribute("x", Number(item.x)), new XAttribute("y", Number(item.y)),
                new XAttribute("width", Number(item.width)), new XAttribute("height", Number(item.height)));
            ApplyPaint(rect, item.color);
            return rect;
        }

        private static XElement RenderFormula(BlockVectorItem item, string prefix)
        {
            if (string.IsNullOrEmpty(item.svg) || item.svg.Length > MaximumSvgChars)
                throw new InvalidDataException("A formula SVG is missing or too large.");
            var settings = new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null,
                IgnoreProcessingInstructions = true, IgnoreComments = true, MaxCharactersInDocument = MaximumSvgChars };
            XElement root;
            using (var xml = XmlReader.Create(new StringReader(item.svg), settings)) root = XDocument.Load(xml).Root;
            if (root == null || root.Name != Svg + "svg") throw new InvalidDataException("Expected an SVG root for the formula.");
            var viewBox = Regex.Split(((string)root.Attribute("viewBox") ?? "").Trim(), @"[\s,]+");
            if (viewBox.Length != 4 || !viewBox.All(ValidNumber) || Double.Parse(viewBox[2], Invariant) <= 0 ||
                Double.Parse(viewBox[3], Invariant) <= 0)
                throw new InvalidDataException("Invalid formula SVG viewBox.");

            var nodes = root.DescendantsAndSelf().ToArray();
            var ids = new Dictionary<string, XName>(StringComparer.Ordinal);
            foreach (var node in nodes)
            {
                if (node.Name.Namespace != Svg || !FormulaElements.Contains(node.Name.LocalName) || node.Ancestors().Skip(128).Any())
                    throw new InvalidDataException("Unsupported or deeply nested formula SVG element.");
                var id = (string)node.Attribute("id");
                if (id == null || !IsReferenceTarget(node)) continue;
                if (!FormulaId.IsMatch(id) || ids.ContainsKey(id))
                    throw new InvalidDataException("Invalid or duplicate formula SVG identifier.");
                ids.Add(id, node.Name);
            }

            foreach (var node in nodes)
            {
                var wasText = node.Name == Svg + "text";
                // MathJax uses style for the font of unknown characters. Keep only
                // supported presentation values and never emit a style attribute.
                InlinePresentation(node);
                foreach (var attribute in node.Attributes().ToArray())
                {
                    var name = attribute.Name.LocalName;
                    if (attribute.IsNamespaceDeclaration || name == "id" && !IsReferenceTarget(node) ||
                        !(attribute.Name.Namespace == XNamespace.None || name == "href" && attribute.Name.Namespace == Xlink) ||
                        !(FormulaAttributes.Contains(name) || wasText && TextAttributes.Contains(name)))
                    { attribute.Remove(); continue; }
                    attribute.Value = ValidateFormulaAttribute(node, attribute, prefix, ids);
                }
                if (node.Name == Svg + "use") NormalizeUseReference(node);
                if (wasText) OutlineFormulaText(node);
            }
            root.SetAttributeValue("x", Number(item.x));
            root.SetAttributeValue("y", Number(item.y));
            root.SetAttributeValue("width", Number(item.width));
            root.SetAttributeValue("height", Number(item.height));
            root.SetAttributeValue("preserveAspectRatio", "xMidYMid meet");
            return root;
        }

        private static bool IsReferenceTarget(XElement node) { return node.Name == Svg + "path" || node.Name == Svg + "clipPath"; }

        private static void InlinePresentation(XElement element)
        {
            var style = (string)element.Attribute("style");
            if (string.IsNullOrEmpty(style)) return;
            foreach (var declaration in style.Split(';'))
            {
                var separator = declaration.IndexOf(':');
                if (separator < 1) continue;
                var name = declaration.Substring(0, separator).Trim();
                if (StyleProperties.Contains(name)) element.SetAttributeValue(name, declaration.Substring(separator + 1).Trim());
            }
        }

        private static string ValidateFormulaAttribute(XElement node, XAttribute attribute, string prefix, Dictionary<string, XName> ids)
        {
            var name = attribute.Name.LocalName;
            var value = attribute.Value.Trim();
            switch (name)
            {
                case "id": return prefix + value;
                case "href":
                    if (node.Name == Svg + "use") return ResolveReference(value, prefix, ids, Svg + "path");
                    break;
                case "clip-path":
                    if (value == "none") return value;
                    if (value.StartsWith("url(", StringComparison.OrdinalIgnoreCase) && value.EndsWith(")", StringComparison.Ordinal))
                        return "url(" + ResolveReference(value.Substring(4, value.Length - 5).Trim().Trim('\'', '"'),
                            prefix, ids, Svg + "clipPath") + ")";
                    break;
                case "color": case "fill": case "stroke":
                    if (FormulaPaint.IsMatch(value)) return value;
                    break;
                case "d":
                    if (value == "" || FormulaPath.IsMatch(value)) return value;
                    break;
                case "transform":
                    if (value == "none" || FormulaTransform.IsMatch(value)) return value;
                    break;
                case "viewBox": case "points":
                    if (FormulaCoordinates.IsMatch(value)) return value;
                    break;
                case "stroke-dasharray":
                    if (value == "none" || Regex.Split(value, @"[\s,]+").All(length => FormulaLength.IsMatch(length))) return value;
                    break;
                case "x": case "y": case "x1": case "y1": case "x2": case "y2": case "width": case "height":
                case "r": case "cx": case "cy": case "rx": case "ry": case "stroke-miterlimit": case "stroke-width":
                case "stroke-dashoffset": case "opacity": case "fill-opacity": case "stroke-opacity":
                    if (FormulaLength.IsMatch(value)) return value;
                    break;
                case "font-family": case "font-size": case "font-weight": case "font-style": case "direction":
                case "text-anchor": case "textLength": case "dx": case "dy": case "data-variant":
                    // These attributes are consumed by OutlineFormulaText and omitted from the output.
                    return value;
                default:
                    if (FormulaKeywords.IsMatch(value)) return value;
                    break;
            }
            throw new InvalidDataException("Unsupported formula SVG style or coordinate.");
        }

        private static string ResolveReference(string value, string prefix, Dictionary<string, XName> ids, XName expected)
        {
            XName name;
            if (!value.StartsWith("#", StringComparison.Ordinal) || !ids.TryGetValue(value.Substring(1), out name) || name != expected)
                throw new InvalidDataException("Invalid or external formula SVG reference.");
            return "#" + prefix + value.Substring(1);
        }

        private static void NormalizeUseReference(XElement node)
        {
            var href = node.Attribute("href");
            var xlink = node.Attribute(Xlink + "href");
            if (href == null && xlink == null || href != null && xlink != null && href.Value != xlink.Value)
                throw new InvalidDataException("Missing or ambiguous glyph reference.");
            if (href == null) return;
            // Office's SVG 1.1 importer and current browsers can both resolve xlink:href.
            node.SetAttributeValue(Xlink + "href", href.Value);
            href.Remove();
        }

        private static void OutlineFormulaText(XElement text)
        {
            var content = text.Value;
            if (text.HasElements || content.Length > 16000)
                throw new InvalidDataException("Unsupported nested or oversized formula text.");
            var size = FontLength.Match((string)text.Attribute("font-size") ?? "");
            double em;
            if (!size.Success || !double.TryParse(size.Groups[1].Value, NumberStyles.Float, Invariant, out em) || !Dimension(em))
                throw new InvalidDataException("Invalid formula text size.");
            var variant = (string)text.Attribute("data-variant") ?? "";
            var style = (string)text.Attribute("font-style") ?? (variant.Contains("italic") ? "italic" : "normal");
            var weightValue = (string)text.Attribute("font-weight");
            int weight;
            if (!int.TryParse(weightValue, NumberStyles.Integer, Invariant, out weight))
                weight = weightValue == "bold" || variant.Contains("bold") ? 700 : 400;
            var rtl = (string)text.Attribute("direction") == "rtl";
            var outline = GetOutline(content, (string)text.Attribute("font-family") ?? "serif", em, weight, style, rtl);
            var left = ReadCoordinate(text, "x") + ReadCoordinate(text, "dx");
            var baseline = ReadCoordinate(text, "y") + ReadCoordinate(text, "dy");
            var width = text.Attribute("textLength") != null ? ReadCoordinate(text, "textLength") : outline.Advance;
            var anchor = (string)text.Attribute("text-anchor");
            if (anchor == "middle") left -= width / 2;
            else if (anchor == "end" && !rtl || (anchor == "start" || anchor == null) && rtl) left -= width;

            foreach (var attribute in text.Attributes().Where(a => TextAttributes.Contains(a.Name.LocalName) ||
                a.Name.LocalName == "x" || a.Name.LocalName == "y").ToArray()) attribute.Remove();
            text.Name = Svg + "g";
            text.RemoveNodes();
            if (outline.Path != null) text.Add(PlaceOutline(outline, left, baseline, width));
            else if (HasVisibleCharacters(content)) throw new InvalidDataException("Windows could not outline the text in a formula.");
        }

        private static Outline GetOutline(string text, string family, double em, int weight, string style, bool rtl)
        {
            if (string.IsNullOrWhiteSpace(text)) return new Outline(0, rtl, null);
            var fontStyle = style == "italic" ? FontStyles.Italic : style == "oblique" ? FontStyles.Oblique : FontStyles.Normal;
            var fontWeight = FontWeight.FromOpenTypeWeight(weight > 0 && weight <= 999 ? weight : 400);
            var fonts = (family ?? "").Split(',').Select(value => value.Trim().Trim('"', '\''))
                .Select(value => { string font; return GenericFonts.TryGetValue(value, out font) ? font : value; })
                .Select(value => ResolveFontName(value, fontStyle, fontWeight))
                .Where(value => value != null);
            // Only installed font names are passed to WPF. FontFamily also accepts
            // remote font URLs, which must never come from the WebView payload.
            var typeface = new Typeface(new FontFamily(string.Join(",", fonts.Concat(new[] { "Global User Interface" }).Distinct())),
                fontStyle, fontWeight, FontStretches.Normal);
            var formatted = new FormattedText(text, CultureInfo.CurrentUICulture,
                rtl ? FlowDirection.RightToLeft : FlowDirection.LeftToRight, typeface, em, Brushes.Black, 1.0);
            var geometry = PathGeometry.CreateFromGeometry(formatted.BuildGeometry(new Point(0, -formatted.Baseline)));
            var advance = formatted.WidthIncludingTrailingWhitespace;
            if (geometry.IsEmpty()) return new Outline(advance, rtl, null);
            if (advance <= 0 || !Coordinate(advance)) throw new InvalidDataException("Invalid glyph advance.");
            var data = ((IFormattable)geometry).ToString("0.###", Invariant);
            var path = new XElement(Svg + "path", new XAttribute("fill-rule", geometry.FillRule == FillRule.EvenOdd ? "evenodd" : "nonzero"),
                new XAttribute("d", data.StartsWith("F", StringComparison.Ordinal) ? data.Substring(2).TrimStart() : data));
            return new Outline(advance, rtl, path);
        }

        private static string ResolveFontName(string name, FontStyle style, FontWeight weight)
        {
            if (SystemFontNames.Value.Contains(name)) return name;
            var separator = name.LastIndexOf(' ');
            if (separator <= 0) return null;
            var family = name.Substring(0, separator);
            if (!SystemFontNames.Value.Contains(family)) return null;

            var descriptor = name.Substring(separator + 1);
            var stretch = FontStretches.Normal;
            int namedWeight;
            if (NamedWeights.TryGetValue(descriptor, out namedWeight))
                weight = FontWeight.FromOpenTypeWeight(namedWeight);
            else if (!NamedStretches.TryGetValue(descriptor, out stretch))
                return null;

            // Select the complete face for this entry so the next family in the
            // fallback list still uses its own weight and width.
            var face = new Typeface(new FontFamily(family), style, weight, stretch);
            var names = face.FaceNames;
            string faceName;
            if (!names.TryGetValue(EnglishFontLanguage, out faceName)) faceName = names.Values.FirstOrDefault();
            return faceName == null ? null : family + " " + faceName;
        }

        private static XElement PlaceOutline(Outline outline, double x, double baseline, double width)
        {
            if (width <= 0 || !Coordinate(width)) throw new InvalidDataException("Invalid text layout width.");
            // Chromium already chose line breaks and allocated the advance. Match
            // that horizontal advance, while retaining Windows' actual outlines.
            var scale = width / outline.Advance;
            var origin = outline.RightToLeft ? x + width : x;
            outline.Path.SetAttributeValue("transform", "translate(" + Number(origin) + " " + Number(baseline) +
                ") scale(" + Number(scale) + " 1)");
            return outline.Path;
        }

        private static void ApplyPaint(XElement element, string color)
        {
            if (color == null || !RgbColor.IsMatch(color)) throw new InvalidDataException("Invalid text or background color.");
            element.SetAttributeValue("fill", color.Substring(0, 7));
            if (color.Length == 9)
                element.SetAttributeValue("fill-opacity", Number(int.Parse(color.Substring(7, 2), NumberStyles.HexNumber, Invariant) / 255.0));
        }

        private static double ReadCoordinate(XElement element, string name)
        {
            var attribute = element.Attribute(name);
            if (attribute == null) return 0;
            double value;
            if (!Double.TryParse(attribute.Value, NumberStyles.Float, Invariant, out value) || !Coordinate(value))
                throw new InvalidDataException("Invalid formula text position.");
            return value;
        }

        private static bool Dimension(double value) { return value > 0 && value <= 14400; }
        private static bool Coordinate(double value) { return value >= -100000000 && value <= 100000000; }
        private static bool ValidNumber(string value)
        {
            double parsed;
            return Double.TryParse(value, NumberStyles.Float, Invariant, out parsed) && Coordinate(parsed);
        }
        private static bool HasVisibleCharacters(string text) { return text.Any(character =>
            !char.IsWhiteSpace(character) && !char.IsControl(character) && CharUnicodeInfo.GetUnicodeCategory(character) != UnicodeCategory.Format); }
        private static string Number(double value) { return value.ToString("0.######", Invariant); }

        private sealed class Outline
        {
            internal readonly double Advance;
            internal readonly bool RightToLeft;
            internal readonly XElement Path;

            internal Outline(double advance, bool rightToLeft, XElement path)
            { Advance = advance; RightToLeft = rightToLeft; Path = path; }
        }
    }
}
