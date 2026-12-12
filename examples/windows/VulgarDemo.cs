// SPDX-License-Identifier: GPL-3.0-or-later
using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Web.Script.Serialization;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class VulgarDemo : Form
{
    private const string Host = "vulgar-demo.invalid";
    private const string Origin = "https://" + Host;
    private static readonly string Data = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VulgarSDK", "Demo");
    private readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill };
    private readonly Timer deadline = new Timer { Interval = 60000 };
    private readonly bool testing;
    private readonly bool startWithFormula;
    private readonly string hostFeaturesJson;
    private bool verifiedFormulaSave;
    private bool finished;
    private int exitCode;

    [STAThread]
    private static int Main(string[] args)
    {
        bool test = Array.IndexOf(args, "--self-test") >= 0;
        try
        {
            Directory.CreateDirectory(Data);
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using (var demo = new VulgarDemo(test, args))
            {
                Application.Run(demo);
                return demo.exitCode;
            }
        }
        catch (Exception error)
        {
            Report(test, error.ToString());
            return 1;
        }
    }

    private static void Report(bool test, string message)
    {
        if (!test)
        {
            MessageBox.Show(message, "Vulgar SDK", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }
        try { File.WriteAllText(Path.Combine(Data, "self-test.log"), DateTime.UtcNow.ToString("u") + " " + message); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    private VulgarDemo(bool test, string[] args)
    {
        testing = test;
        startWithFormula = !test && Array.IndexOf(args, "--formula") >= 0;
        bool disableEquationNumbers = Array.IndexOf(args, "--no-equation-numbers") >= 0;
        hostFeaturesJson = Serializer().Serialize(new {
            equationNumbering = !disableEquationNumbers,
            excalidraw = Array.IndexOf(args, "--excalidraw") >= 0,
            mermaid = Array.IndexOf(args, "--mermaid") >= 0,
            citations = Array.IndexOf(args, "--citations") >= 0,
            mathFonts = Array.IndexOf(args, "--default-math-font") >= 0 ? "default" : "all"
        });
        Text = disableEquationNumbers ? "Vulgar SDK · 无公式编号" : "Vulgar SDK";
        AutoScaleMode = AutoScaleMode.Dpi;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1280, 820);
        MinimumSize = new Size(720, 500);
        if (test)
        {
            // A live, sized WebView is required for layout and animation frames.
            ShowInTaskbar = false;
            Opacity = 0;
            exitCode = 1;
            deadline.Tick += delegate { Finish(2, "Timed out waiting for #status[data-ready]."); };
        }
        else WindowState = FormWindowState.Maximized;
        Controls.Add(web);
        Shown += Start;
        FormClosing += CheckClose;
        FormClosed += delegate { finished = true; deadline.Dispose(); };
    }

    protected override bool ShowWithoutActivation { get { return testing; } }

    private void Finish(int code, string message)
    {
        if (finished) return;
        finished = true;
        exitCode = code;
        deadline.Stop();
        // Leave the WebView callback before closing its window or opening a dialog.
        BeginInvoke(new Action(delegate { Report(testing, message); Close(); }));
    }

    private static bool LocalPage(string uri)
    {
        Uri url;
        return Uri.TryCreate(uri, UriKind.Absolute, out url) &&
            url.GetLeftPart(UriPartial.Authority) == Origin &&
            (url.AbsolutePath == "/index.html" || url.AbsolutePath == "/document.html");
    }

    private static bool LocalResource(string uri)
    {
        return uri.StartsWith(Origin + "/", StringComparison.OrdinalIgnoreCase) ||
            uri.StartsWith("blob:" + Origin + "/", StringComparison.OrdinalIgnoreCase) ||
            uri.StartsWith("data:", StringComparison.OrdinalIgnoreCase) ||
            uri == "about:blank" || uri == "about:srcdoc";
    }

    private async void Start(object sender, EventArgs e)
    {
        if (testing) deadline.Start();
        try
        {
            string folder = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app");
            if (!File.Exists(Path.Combine(folder, "index.html")))
                throw new FileNotFoundException("Keep the app folder next to VulgarDemo.exe.");
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Data, testing ? "TestProfile" : "Profile"));
            if (finished) return;
            await web.EnsureCoreWebView2Async(env);
            if (finished) return;
            var core = web.CoreWebView2;
            core.SetVirtualHostNameToFolderMapping(Host, folder, CoreWebView2HostResourceAccessKind.DenyCors);
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.IsWebMessageEnabled = true;
            core.WebMessageReceived += OnMessage;
            core.NavigationStarting += (s, args) => { args.Cancel = !LocalPage(args.Uri); };
            core.FrameNavigationStarting += (s, args) => { args.Cancel = !LocalResource(args.Uri); };
            core.NewWindowRequested += (s, args) => {
                args.Handled = true;
                if (LocalPage(args.Uri)) core.Navigate(args.Uri);
            };
            core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
            core.WebResourceRequested += (s, args) => {
                if (!LocalResource(args.Request.Uri))
                    args.Response = env.CreateWebResourceResponse(null, 403, "Offline demo", "");
            };
            core.DownloadStarting += Download;
            core.NavigationCompleted += (s, args) => {
                if (!args.IsSuccess && args.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                    Finish(1, "Could not load the local example. " + args.WebErrorStatus);
            };
            await core.AddScriptToExecuteOnDocumentCreatedAsync(
                "if (window === top && location.origin === 'https://vulgar-demo.invalid') window.vulgarDemoFeatures = " + hostFeaturesJson + ";");
            if (startWithFormula)
                await core.AddScriptToExecuteOnDocumentCreatedAsync(
                    "if (window === top && location.href === 'https://vulgar-demo.invalid/index.html') window.vulgarDemoInitialMode = 'formula';");
            // The editor can have focus inside an iframe. Register in each local document.
            await core.AddScriptToExecuteOnDocumentCreatedAsync(@"
                if (location.origin === 'https://vulgar-demo.invalid') {
                    addEventListener('keydown', event => {
                        if (event.isComposing || event.shiftKey || event.metaKey) return;
                        if (event.altKey && !event.ctrlKey && event.key === 'Home') {
                            event.preventDefault();
                            if (top.location.pathname !== '/index.html') top.location.href = '/index.html';
                            return;
                        }
                        if (!event.ctrlKey || event.altKey) return;
                        const key = event.key.toLowerCase();
                        if (key !== 'o' && key !== 's') return;
                        event.preventDefault();
                        event.stopImmediatePropagation();
                        const action = top.document.getElementById(key === 'o' ? 'open' : 'save');
                        if (!event.repeat && action && !action.disabled) action.click();
                    }, true);
                }");
            if (finished) return;
            core.Navigate(Origin + "/index.html");
            if (!testing) { web.Focus(); return; }
            bool exercised = false;
            while (!finished)
            {
                await Task.Delay(250);
                if (finished) return;
                string result = await core.ExecuteScriptAsync(@"(() => {
                    const status = document.getElementById('status');
                    if (!status) return null;
                    if (status.hasAttribute('data-error')) return 'Error: ' + status.textContent;
                    return status.hasAttribute('data-ready') ? 'ready' : null;
                })()");
                if (result == "\"ready\"")
                {
                    if (!exercised)
                    {
                        exercised = true;
                        string started = await core.ExecuteScriptAsync(@"(async () => {
                          const status = document.getElementById('status');
                          try {
                            const blockFrame = document.querySelector('#editor iframe');
                            const fontPicker = blockFrame.contentDocument.getElementById('mathFont');
                            const defaultOnly = window.vulgarDemoFeatures.mathFonts === 'default';
                            if (fontPicker.disabled !== defaultOnly || fontPicker.options.length !== (defaultOnly ? 1 : 12))
                                throw Error('Unexpected math font choices in the live example.');
                            const editor = blockFrame.contentWindow.vulgarEditor;
                            const count = await editor.measureEquationNumberCount();
                            if (count !== (window.vulgarDemoFeatures?.equationNumbering === false ? 0 : 2))
                                throw Error('Unexpected equation count in the live example: ' + count);
                            editor.setWidth(430);
                            if (!editor.isDirty()) throw Error('No edit recorded');
                            await document.getElementById('save').onclick();
                            if (editor.isDirty()) throw Error('Write acknowledgment failed');
                            await document.getElementById('svg').onclick();
                            if (status.hasAttribute('data-error')) throw Error(status.textContent);
                            if (document.getElementById('svg').hidden) throw Error('No SVG action');
                            localStorage.removeItem('vulgar-notes.formula-editor.views');
                            async function switchEditor(button, selector, method) {
                                document.getElementById(button).click();
                                for (let attempt = 0; attempt < 200; attempt++) {
                                    if (status.hasAttribute('data-error')) throw Error(status.textContent);
                                    const frame = document.querySelector(selector);
                                    const api = frame?.contentWindow?.vulgarEditor;
                                    if (frame?.getBoundingClientRect().width && typeof api?.[method] === 'function' &&
                                        window.vulgarDemo.state() !== 'busy') {
                                        await api.settle();
                                        return frame;
                                    }
                                    await new Promise(resolve => setTimeout(resolve, 50));
                                }
                                throw Error('Editor failed to open: ' + button);
                            }
                            const frame = await switchEditor('formulaMode', '#formulaEditor iframe', 'latex');
                            const doc = frame.contentDocument, api = frame.contentWindow.vulgarEditor;
                            const layout = doc.querySelector('#mathPanel #formulaLayout');
                            if (!layout || !doc.querySelector('#mathPanel #showLatex') || !doc.getElementById('formulaInspector').hidden)
                                throw Error('Single formula controls or inspector did not match the expected layout');
                            if (api.content().source.replace(/[{}]/g, '') !== 'E=mc^2')
                                throw Error('Unexpected initial formula: ' + api.content().source);
                            layout.value = layout.value === 'inline' ? 'display' : 'inline';
                            layout.dispatchEvent(new frame.contentWindow.Event('change', {bubbles:true}));
                            if (!api.isDirty()) throw Error('Single formula layout edit was lost');
                            await document.getElementById('save').onclick();
                            if (api.isDirty() || status.hasAttribute('data-error')) throw Error('Single formula save failed: ' + status.textContent);
                            await switchEditor('blockMode', '#editor iframe', 'exportBlock');
                            status.dataset.verified = '1';
                          } catch (error) { status.dataset.error = ''; status.textContent = error.message; }
                        })(); 'started'");
                        if (started != "\"started\"") throw new InvalidOperationException("The desktop self-test script did not start.");
                    }
                    else if (await core.ExecuteScriptAsync("document.getElementById('status').dataset.verified === '1'") == "true")
                    {
                        if (!verifiedFormulaSave) Finish(1, "The native host did not receive a single formula save.");
                        else Finish(0, "PASS  Offline block and formula editors, switching, native save acknowledgments and outlined SVG export.");
                    }
                }
                else if (result != "null") Finish(1, result);
            }
        }
        catch (WebView2RuntimeNotFoundException)
        {
            Finish(1, "Install the Microsoft Edge WebView2 Runtime for Windows, then reopen VulgarDemo.");
        }
        catch (Exception error) { Finish(1, error.ToString()); }
    }

    private bool checkingClose, allowClose, writing;
    private sealed class Request
    {
        public string type { get; set; }
        public int id { get; set; }
        public string kind { get; set; }
        public string data { get; set; }
    }
    private static JavaScriptSerializer Serializer()
    {
        return new JavaScriptSerializer { MaxJsonLength = 24 * 1024 * 1024 };
    }
    private void Send(object value)
    {
        if (!finished && web.CoreWebView2.Source == Origin + "/index.html")
            web.CoreWebView2.PostWebMessageAsJson(Serializer().Serialize(value));
    }
    private static string[] InstalledFonts()
    {
        using (var fonts = new System.Drawing.Text.InstalledFontCollection())
            return fonts.Families.Select(f => f.Name).OrderBy(n => n).ToArray();
    }
    private async void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        if (finished || args.Source != Origin + "/index.html") return;
        Request request;
        try { request = Serializer().Deserialize<Request>(args.WebMessageAsJson); }
        catch (Exception) { return; }
        if (request == null) return;
        if (request.type == "ready")
        {
            try { Send(new { type = "fonts", fonts = await Task.Run((Func<string[]>)InstalledFonts) }); }
            catch (Exception) { /* The default font list and text field remain usable. */ }
            return;
        }
        if (request.type == "closeReady") { BeginInvoke(new Action(Close)); return; }
        if (request.type != "write" || writing || request.data == null ||
            (request.kind != "svg" && request.kind != "vblock" && request.kind != "vulgar-math")) return;
        writing = true;
        // Do not open modal dialogs inside a WebView2 event callback.
        BeginInvoke(new Action(delegate {
            bool ok = false;
            string error = null;
            try
            {
                var data = request.kind == "svg" ? VulgarSdk.BlockSvg.Export(request.data) : request.data;
                if (testing)
                {
                    if (request.kind == "svg" && !data.Contains("<path")) throw new InvalidDataException("Empty SVG.");
                    if (request.kind == "vulgar-math")
                    {
                        var formula = Serializer().Deserialize<System.Collections.Generic.Dictionary<string, object>>(data);
                        if (!Object.Equals(formula["format"], "vulgar-notes-formula"))
                            throw new InvalidDataException("Unexpected single formula file format.");
                        verifiedFormulaSave = true;
                    }
                    ok = true;
                }
                else using (var picker = new SaveFileDialog())
                {
                    bool isFormula = request.kind == "vulgar-math";
                    picker.FileName = (isFormula ? "formula." : "content.") + request.kind;
                    picker.DefaultExt = request.kind;
                    picker.Filter = request.kind == "svg" ? "SVG (*.svg)|*.svg" :
                        isFormula ? "Vulgar (*.vulgar-math)|*.vulgar-math" : "Vulgar (*.vblock)|*.vblock";
                    picker.RestoreDirectory = true;
                    if (picker.ShowDialog(this) == DialogResult.OK)
                    {
                        var target = picker.FileName;
                        var temp = Path.Combine(Path.GetDirectoryName(target), Path.GetRandomFileName());
                        try
                        {
                            using (var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                            using (var writer = new StreamWriter(stream, new System.Text.UTF8Encoding(false)))
                                writer.Write(data);
                            if (File.Exists(target)) File.Replace(temp, target, null);
                            else File.Move(temp, target);
                            ok = true;
                        }
                        finally { if (File.Exists(temp)) File.Delete(temp); }
                    }
                }
            }
            catch (Exception ex) { error = ex.Message; }
            finally
            {
                writing = false;
                Send(new { type = "written", id = request.id, ok, error });
            }
        }));
    }
    private async void CheckClose(object sender, FormClosingEventArgs args)
    {
        if (finished || allowClose || testing || web.CoreWebView2 == null ||
            web.CoreWebView2.Source != Origin + "/index.html") return;
        args.Cancel = true;
        if (writing || checkingClose) return;
        checkingClose = true;
        try
        {
            var state = await web.CoreWebView2.ExecuteScriptAsync("window.vulgarDemo?.state() ?? 'clean'");
            if (state == "\"busy\"") return;
            if (state != "\"clean\"")
            {
                var answer = MessageBox.Show(this, "有未保存的修改。是否保存后关闭？",
                    "Vulgar SDK", MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
                if (answer == DialogResult.Cancel) return;
                if (answer == DialogResult.Yes)
                {
                    await web.CoreWebView2.ExecuteScriptAsync("window.vulgarDemo.saveOnClose()");
                    return;
                }
            }
            allowClose = true;
            BeginInvoke(new Action(Close));
        }
        catch (Exception ex) { Report(false, ex.Message); }
        finally { checkingClose = false; }
    }

    private void Download(object sender, CoreWebView2DownloadStartingEventArgs e)
    {
        e.Handled = true;
        if (testing || !LocalResource(e.DownloadOperation.Uri)) { e.Cancel = true; return; }
        var deferral = e.GetDeferral();
        BeginInvoke(new Action(delegate {
            try
            {
                using (var picker = new SaveFileDialog())
                {
                    picker.FileName = Path.GetFileName(e.ResultFilePath);
                    picker.DefaultExt = Path.GetExtension(picker.FileName).TrimStart('.');
                    picker.RestoreDirectory = true;
                    if (picker.ShowDialog(this) == DialogResult.OK) e.ResultFilePath = picker.FileName;
                    else e.Cancel = true;
                }
            }
            finally { deferral.Complete(); }
        }));
    }
}
