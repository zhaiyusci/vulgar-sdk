// SPDX-License-Identifier: GPL-3.0-or-later
using System;
using System.IO;
using System.Linq;
using System.Web.Script.Serialization;
using System.Xml;
using System.Xml.Linq;
using VulgarSdk;

internal static class BlockSvgTests
{
    private static readonly XNamespace Svg = "http://www.w3.org/2000/svg";
    private static readonly XNamespace Link = "http://www.w3.org/1999/xlink";
    private const string Formula = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 10'>" +
        "<defs><path id='glyph' d='M0 0 L5 10 L10 0 Z'/></defs><use href='#glyph'/>" +
        "<text x='12' y='8' font-size='8' font-family='Arial'>x</text></svg>";

    private static string Fixture(string formula, int height, string fill)
    {
        var data = new {
            version = 1, kind = "document", layoutWidthPt = 110, widthPt = 110,
            contentHeightPt = 40, heightPt = height, paddingPt = 5,
            fillColor = fill, borderColor = "#203040", borderWidthPt = 2,
            vectorScene = new { widthPt = 100, heightPt = 40, items = new object[] {
                new { kind = "rect", x = 0, y = 0, width = 44, height = 18, color = "#ffff0080" },
                new { kind = "text", x = 1, y = 13, width = 42, height = 16, text = "字体 Ab",
                    fontFamily = "Arial, Microsoft YaHei, sans-serif", fontSize = 12, fontWeight = 700,
                    fontStyle = "italic", direction = "ltr", color = "#112233" },
                new { kind = "svg", x = 2, y = 20, width = 20, height = 10, svg = formula },
                new { kind = "svg", x = 32, y = 20, width = 20, height = 10, svg = formula }
            }}
        };
        return new JavaScriptSerializer().Serialize(data);
    }

    private static void Check(bool ok, string error)
    {
        if (!ok) throw new InvalidOperationException(error);
    }

    private static void Reject(string json)
    {
        try { BlockSvg.Export(json); }
        catch (InvalidDataException) { return; }
        catch (XmlException) { return; }
        throw new InvalidOperationException("An invalid scene was accepted.");
    }

    private static void RejectViewport(string json, double? width, double? height, BlockVerticalAlignment alignment)
    {
        try { BlockSvg.Export(json, width, height, alignment); }
        catch (ArgumentException) { return; }
        throw new InvalidOperationException("An invalid viewport was accepted.");
    }

    private static XElement CheckSvg(string svg)
    {
        var root = XElement.Parse(svg);
        Check(root.Name == Svg + "svg", "Wrong root.");
        Check(!root.Descendants(Svg + "text").Any(), "An SVG still depends on text rendering.");
        var ids = root.DescendantsAndSelf().Attributes("id").Select(a => a.Value).ToArray();
        Check(ids.Length == ids.Distinct().Count(), "Formula IDs collided.");
        foreach (var use in root.Descendants(Svg + "use"))
        {
            var link = (string)use.Attribute(Link + "href");
            Check(link != null && link.StartsWith("#") && ids.Contains(link.Substring(1)), "Unresolved glyph.");
        }
        return root;
    }

    private static void CheckViewport()
    {
        var json = Fixture(Formula, 50, "#f4f6ff");
        var alignments = new[] { BlockVerticalAlignment.Top, BlockVerticalAlignment.Middle, BlockVerticalAlignment.Bottom };
        var expectedY = new[] { "5", "-5", "-15" };
        for (var i = 0; i < alignments.Length; i++)
        {
            var root = CheckSvg(BlockSvg.Export(json, 70, 30, alignments[i]));
            Check((string)root.Attribute("viewBox") == "0 0 70 30", "Viewport size does not match.");
            var clip = root.Element(Svg + "defs").Element(Svg + "clipPath");
            var bounds = clip.Element(Svg + "rect");
            Check((string)bounds.Attribute("x") == "5" && (string)bounds.Attribute("y") == "5" &&
                  (string)bounds.Attribute("width") == "60" && (string)bounds.Attribute("height") == "20",
                "Viewport clip does not respect padding.");
            var group = root.Element(Svg + "g");
            Check((string)group.Attribute("clip-path") == "url(#" + (string)clip.Attribute("id") + ")", "Missing viewport clip.");
            var content = group.Element(Svg + "svg");
            Check((string)content.Attribute("x") == "5" && (string)content.Attribute("y") == expectedY[i],
                "Incorrect placement in the clipped viewport.");
            Check((string)content.Attribute("viewBox") == "0 0 100 40" &&
                  (string)content.Attribute("width") == "100" && (string)content.Attribute("height") == "40",
                "The viewport must not scale the authored content.");
            var rectangles = root.Elements(Svg + "rect").ToArray();
            Check((string)rectangles[0].Attribute("fill") == "#f4f6ff" &&
                  (string)rectangles[0].Attribute("width") == "70" && (string)rectangles[0].Attribute("height") == "30",
                "Frame fill must cover the whole clipped viewport.");
            Check((string)rectangles[1].Attribute("width") == "68" && (string)rectangles[1].Attribute("height") == "28" &&
                  (string)rectangles[1].Attribute("stroke-width") == "2", "Border must fit inside the clipped viewport.");
        }

        var taller = CheckSvg(BlockSvg.Export(json, null, 75, BlockVerticalAlignment.Bottom));
        Check((string)taller.Attribute("viewBox") == "0 0 110 75" &&
              (string)taller.Element(Svg + "g").Element(Svg + "svg").Attribute("y") == "30",
            "Automatic width and bottom placement in a taller viewport do not match.");
        var narrow = CheckSvg(BlockSvg.Export(json, 1, null));
        Check((string)narrow.Attribute("viewBox") == "0 0 1 50" &&
              (string)narrow.Descendants(Svg + "clipPath").First().Element(Svg + "rect").Attribute("width") == "0" &&
              (string)narrow.Elements().Last().Attribute("fill") == "#203040",
            "A narrow viewport must clamp the clip and border to its edges.");
        RejectViewport(json, 0, 30, BlockVerticalAlignment.Top);
        RejectViewport(json, 70, 14401, BlockVerticalAlignment.Top);
        RejectViewport(json, 70, Double.NaN, BlockVerticalAlignment.Top);
        RejectViewport(json, 70, 30, (BlockVerticalAlignment)17);
    }

    [STAThread]
    public static void Main(string[] args)
    {
        var xml = CheckSvg(BlockSvg.Export(Fixture(Formula, 50, "#f4f6ff")));
        Check((string)xml.Attribute("viewBox") == "0 0 110 50", "Incorrect size.");
        Check((string)xml.Elements().First().Attribute("fill") == "#f4f6ff", "Missing frame fill.");
        var scene = xml.Element(Svg + "svg");
        Check((string)scene.Attribute("x") == "5" && (string)scene.Attribute("y") == "5", "Incorrect padding.");
        Check((string)xml.Elements().Last().Attribute("stroke-width") == "2", "Missing inset border.");
        Check(scene.Descendants(Svg + "path").Count() == 5, "Expected text and formula outlines.");
        Check(scene.Descendants(Svg + "rect").Any(r => r.Attribute("fill-opacity") != null), "Lost text highlight.");
        Check(CheckSvg(BlockSvg.Export(Fixture(Formula, 50, ""))).Elements().First().Name == Svg + "svg", "Opaque frame.");
        Reject("{}");
        Reject(Fixture(Formula, 51, ""));
        Reject(Fixture(Formula, 50, "url(https://example.invalid/x)"));
        Reject(Fixture(Formula.Replace("#glyph", "https://example.invalid/x"), 50, ""));
        Reject(Fixture(Formula.Replace("</svg>", "<script/></svg>"), 50, ""));
        Reject(Fixture("<!DOCTYPE svg>" + Formula, 50, ""));
        Reject(Fixture(Formula.Replace("viewBox='0 0 20 10'", "viewBox='0 0 0 10'"), 50, ""));
        CheckViewport();
        Console.WriteLine("BlockSvg geometry, outlines, local references and rejection checks passed.");

        if (args.Length == 2)
        {
            var real = BlockSvg.Export(File.ReadAllText(args[0]));
            var root = CheckSvg(real);
            File.WriteAllText(args[1], real);
            Console.WriteLine("Exported {0}, {1} paths.", root.Attribute("viewBox").Value, root.Descendants(Svg + "path").Count());
        }
    }
}
