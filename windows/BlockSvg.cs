// SPDX-License-Identifier: GPL-3.0-or-later
using System;
using System.Globalization;
using System.IO;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Xml.Linq;

namespace VulgarSdk
{
    public enum BlockVerticalAlignment { Top, Middle, Bottom }

    /// <summary>Convert a version 1 VectorBlock into a self-contained SVG with outlined text.</summary>
    public static class BlockSvg
    {
        private const int MaxJsonChars = 12 * 1024 * 1024;
        private static readonly XNamespace Svg = "http://www.w3.org/2000/svg";
        private static readonly Regex Color = new Regex(@"\A#[0-9a-fA-F]{6}\z", RegexOptions.CultureInvariant);

        // Only bind fields that affect the frame. The document and LaTeX remain opaque.
        private sealed class Frame
        {
            public int version { get; set; }
            public string kind { get; set; }
            public double layoutWidthPt { get; set; }
            public double paddingPt { get; set; }
            public string fillColor { get; set; }
            public double borderWidthPt { get; set; }
            public string borderColor { get; set; }
            public double widthPt { get; set; }
            public double heightPt { get; set; }
            public double contentHeightPt { get; set; }
            public BlockVectorScene vectorScene { get; set; }
        }

        /// <param name="vectorBlockJson">JSON from exportVectorBlock(), renderVector() or vn_export_vector_block().</param>
        /// <returns>An SVG string sized in points, with padding, background and an inset border.</returns>
        public static string Export(string vectorBlockJson)
        {
            return ExportCore(vectorBlockJson, null, null, BlockVerticalAlignment.Top, false);
        }

        /// <summary>Place a vector block in a clipped viewport without changing its typesetting dimensions.</summary>
        /// <param name="vectorBlockJson">JSON from exportVectorBlock(), renderVector() or vn_export_vector_block().</param>
        /// <param name="viewportWidthPt">Output width in points. Null uses the authored width.</param>
        /// <param name="viewportHeightPt">Output height in points. Null uses the measured height and padding.</param>
        /// <param name="alignment">Vertical placement within the padded viewport.</param>
        public static string Export(string vectorBlockJson, double? viewportWidthPt, double? viewportHeightPt,
            BlockVerticalAlignment alignment = BlockVerticalAlignment.Top)
        {
            if ((viewportWidthPt.HasValue && !InRange(viewportWidthPt.Value, 1, 14400)) ||
                (viewportHeightPt.HasValue && !InRange(viewportHeightPt.Value, 1, 14400)) ||
                !Enum.IsDefined(typeof(BlockVerticalAlignment), alignment))
                throw new ArgumentException("Invalid block viewport dimensions or alignment.");
            return ExportCore(vectorBlockJson, viewportWidthPt, viewportHeightPt, alignment, true);
        }

        private static string ExportCore(string vectorBlockJson, double? viewportWidthPt, double? viewportHeightPt,
            BlockVerticalAlignment alignment, bool clip)
        {
            if (String.IsNullOrWhiteSpace(vectorBlockJson) || vectorBlockJson.Length > MaxJsonChars)
                throw new InvalidDataException("Missing or oversized VectorBlock JSON.");
            var json = new JavaScriptSerializer { MaxJsonLength = MaxJsonChars, RecursionLimit = 64 };
            var frame = json.Deserialize<Frame>(vectorBlockJson);
            if (frame == null || frame.version != 1 || frame.kind != "document" || frame.vectorScene == null)
                throw new InvalidDataException("Expected a version 1 VectorBlock with a vectorScene.");

            var scene = frame.vectorScene;
            var layoutWidth = frame.layoutWidthPt;
            var pad = frame.paddingPt;
            var naturalHeight = scene.heightPt + 2 * pad;
            // The renderer is authoritative for line layout and content height.
            // Reject a stale envelope instead of stretching it to an authored height.
            if (!InRange(layoutWidth, 1, 14400) || !InRange(pad, 0, 144) || layoutWidth - 2 * pad < 1 ||
                !InRange(naturalHeight, 1, 14400) || !Matches(layoutWidth, frame.widthPt) ||
                !Matches(naturalHeight, frame.heightPt) || !Matches(scene.heightPt, frame.contentHeightPt) ||
                !Matches(scene.widthPt, layoutWidth - 2 * pad))
                throw new InvalidDataException("The block dimensions do not match its scene and padding.");
            if (!InRange(frame.borderWidthPt, 0, 24) ||
                (!String.IsNullOrEmpty(frame.fillColor) && !Color.IsMatch(frame.fillColor)) ||
                (frame.borderWidthPt > 0 && String.IsNullOrEmpty(frame.borderColor)) ||
                (!String.IsNullOrEmpty(frame.borderColor) && !Color.IsMatch(frame.borderColor)))
                throw new InvalidDataException("Invalid block fill or border.");

            var content = SystemOutlineSvg.Render(scene);
            var width = viewportWidthPt ?? layoutWidth;
            var height = viewportHeightPt ?? naturalHeight;
            var root = new XElement(Svg + "svg",
                new XAttribute("width", Number(width) + "pt"), new XAttribute("height", Number(height) + "pt"),
                new XAttribute("viewBox", "0 0 " + Number(width) + " " + Number(height)));
            if (!String.IsNullOrEmpty(frame.fillColor))
                root.Add(new XElement(Svg + "rect", new XAttribute("width", Number(width)),
                    new XAttribute("height", Number(height)), new XAttribute("fill", frame.fillColor)));

            // Nested SVG dimensions use the outer viewBox's point units.
            var freeHeight = height - 2 * pad - scene.heightPt;
            var offset = alignment == BlockVerticalAlignment.Bottom ? freeHeight :
                alignment == BlockVerticalAlignment.Middle ? freeHeight / 2 : 0;
            content.SetAttributeValue("x", Number(pad));
            content.SetAttributeValue("y", Number(pad + offset));
            content.SetAttributeValue("width", Number(scene.widthPt));
            content.SetAttributeValue("height", Number(scene.heightPt));
            content.SetAttributeValue("overflow", "visible");
            if (clip)
            {
                var clipId = "viewport-" + Guid.NewGuid().ToString("N");
                var bounds = new XElement(Svg + "rect", new XAttribute("x", Number(pad)), new XAttribute("y", Number(pad)),
                    new XAttribute("width", Number(Math.Max(0, width - 2 * pad))),
                    new XAttribute("height", Number(Math.Max(0, height - 2 * pad))));
                root.AddFirst(new XElement(Svg + "defs", new XElement(Svg + "clipPath", new XAttribute("id", clipId), bounds)));
                root.Add(new XElement(Svg + "g", new XAttribute("clip-path", "url(#" + clipId + ")"), content));
            }
            else root.Add(content);

            if (frame.borderWidthPt > 0)
            {
                var border = Math.Min(frame.borderWidthPt, Math.Min(width, height));
                // An inset stroke with a zero-size center line paints nothing in SVG.
                if (border == width || border == height)
                    root.Add(new XElement(Svg + "rect", new XAttribute("width", Number(width)),
                        new XAttribute("height", Number(height)), new XAttribute("fill", frame.borderColor)));
                else
                    root.Add(new XElement(Svg + "rect",
                        new XAttribute("x", Number(border / 2)), new XAttribute("y", Number(border / 2)),
                        new XAttribute("width", Number(width - border)), new XAttribute("height", Number(height - border)),
                        new XAttribute("fill", "none"), new XAttribute("stroke", frame.borderColor),
                        new XAttribute("stroke-width", Number(border))));
            }
            var svg = root.ToString(SaveOptions.DisableFormatting);
            if (svg.Length > SystemOutlineSvg.MaximumSvgChars)
                throw new InvalidDataException("Block SVG exceeds the output size limit.");
            return svg;
        }

        private static bool Matches(double a, double b) { return Math.Abs(a - b) <= 0.001; }
        private static bool InRange(double n, double min, double max) { return n >= min && n <= max; }
        private static string Number(double n) { return n.ToString("0.######", CultureInfo.InvariantCulture); }
    }
}
