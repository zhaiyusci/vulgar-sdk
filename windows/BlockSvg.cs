// SPDX-License-Identifier: GPL-3.0-or-later
using System;
using System.Globalization;
using System.IO;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Xml.Linq;

namespace VulgarSdk
{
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
            if (String.IsNullOrWhiteSpace(vectorBlockJson) || vectorBlockJson.Length > MaxJsonChars)
                throw new InvalidDataException("Missing or oversized VectorBlock JSON.");
            var json = new JavaScriptSerializer { MaxJsonLength = MaxJsonChars, RecursionLimit = 64 };
            var frame = json.Deserialize<Frame>(vectorBlockJson);
            if (frame == null || frame.version != 1 || frame.kind != "document" || frame.vectorScene == null)
                throw new InvalidDataException("Expected a version 1 VectorBlock with a vectorScene.");

            var scene = frame.vectorScene;
            var width = frame.layoutWidthPt;
            var pad = frame.paddingPt;
            var height = scene.heightPt + 2 * pad;
            // The renderer is authoritative for line layout and content height.
            // Reject a stale envelope instead of stretching it to an authored height.
            if (!InRange(width, 1, 14400) || !InRange(pad, 0, 144) || width - 2 * pad < 1 ||
                !InRange(height, 1, 14400) || !Matches(width, frame.widthPt) ||
                !Matches(height, frame.heightPt) || !Matches(scene.heightPt, frame.contentHeightPt) ||
                !Matches(scene.widthPt, width - 2 * pad))
                throw new InvalidDataException("The block dimensions do not match its scene and padding.");
            if (!InRange(frame.borderWidthPt, 0, 24) ||
                (!String.IsNullOrEmpty(frame.fillColor) && !Color.IsMatch(frame.fillColor)) ||
                (frame.borderWidthPt > 0 && String.IsNullOrEmpty(frame.borderColor)) ||
                (!String.IsNullOrEmpty(frame.borderColor) && !Color.IsMatch(frame.borderColor)))
                throw new InvalidDataException("Invalid block fill or border.");

            var content = SystemOutlineSvg.Render(scene);
            var root = new XElement(Svg + "svg",
                new XAttribute("width", Number(width) + "pt"), new XAttribute("height", Number(height) + "pt"),
                new XAttribute("viewBox", "0 0 " + Number(width) + " " + Number(height)));
            if (!String.IsNullOrEmpty(frame.fillColor))
                root.Add(new XElement(Svg + "rect", new XAttribute("width", Number(width)),
                    new XAttribute("height", Number(height)), new XAttribute("fill", frame.fillColor)));

            // Nested SVG dimensions use the outer viewBox's point units.
            content.SetAttributeValue("x", Number(pad));
            content.SetAttributeValue("y", Number(pad));
            content.SetAttributeValue("width", Number(scene.widthPt));
            content.SetAttributeValue("height", Number(scene.heightPt));
            content.SetAttributeValue("overflow", "visible");
            root.Add(content);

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
