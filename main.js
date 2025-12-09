/* main.js */
define(function (require, exports, module) {
    "use strict";

    var AppInit          = brackets.getModule("utils/AppInit");
    var CommandManager   = brackets.getModule("command/CommandManager");
    var Commands         = brackets.getModule("command/Commands");
    var Menus            = brackets.getModule("command/Menus");
    var EditorManager    = brackets.getModule("editor/EditorManager");
    var DocumentManager  = brackets.getModule("document/DocumentManager");
    var WorkspaceManager = brackets.getModule("view/WorkspaceManager");
    var ProjectManager   = brackets.getModule("project/ProjectManager");

    var EXTENSION_ID     = "htmlCssActiveLineInspector";
    var CMD_TOGGLE_PANEL = EXTENSION_ID + ".togglePanel";

    var panel         = null;
    var $panel        = null;
    var $content      = null;
    var currentEditor = null;
    var updateTimer   = null;

    // Laatste zoekresultaten (voor terugschrijven / springen)
    var lastResults   = [];

    var $ = window.$ || window.jQuery;

    function escapeRegExp(str) {
        return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }

    function escapeHtml(str) {
        if (!str) {
            return "";
        }
        return String(str).replace(/[&<>]/g, function (ch) {
            if (ch === "&") { return "&amp;"; }
            if (ch === "<") { return "&lt;"; }
            if (ch === ">") { return "&gt;"; }
            return ch;
        });
    }

    /**
     * Textarea automatisch op hoogte brengen op basis van de inhoud.
     */
    function autoResize($ta) {
        if (!$ta || !$ta.length) {
            return;
        }
        $ta.css("height", "auto");
        var el = $ta[0];
        if (el && el.scrollHeight) {
            $ta.css("height", el.scrollHeight + "px");
        }
    }

    /**
     * Bepaal selectors (class, id, tag) op basis van de actieve HTML-regel.
     */
    function detectSelectors(lineText, ch) {
        if (!lineText) {
            return [];
        }

        var selectors = [];

        // class="..."
        var classMatch = /class\s*=\s*("([^"]*)"|'([^']*)')/.exec(lineText);
        if (classMatch) {
            var classValue = classMatch[2] || classMatch[3] || "";
            classValue = classValue.trim();

            if (classValue) {
                var classes   = classValue.split(/\s+/);
                var attrStart = classMatch.index + classMatch[0].indexOf(classValue);
                var offset    = ch - attrStart;

                if (offset >= 0 && offset <= classValue.length) {
                    var cumulative = 0;
                    var i;
                    for (i = 0; i < classes.length; i++) {
                        var name = classes[i];
                        if (!name) {
                            continue;
                        }
                        var start = cumulative;
                        var end   = cumulative + name.length;
                        if (offset >= start && offset <= end) {
                            selectors.push("." + name);
                            break;
                        }
                        cumulative += name.length + 1; // spatie
                    }
                }

                if (!selectors.length) {
                    var j;
                    for (j = 0; j < classes.length; j++) {
                        if (classes[j]) {
                            selectors.push("." + classes[j]);
                        }
                    }
                }
            }
        }

        // id="..."
        var idMatch = /id\s*=\s*("([^"]*)"|'([^']*)')/.exec(lineText);
        if (idMatch) {
            var idValue = idMatch[2] || idMatch[3] || "";
            idValue = idValue.trim();
            if (idValue) {
                selectors.push("#" + idValue);
            }
        }

        // fallback: tag
        if (!selectors.length) {
            var before = lineText.slice(0, ch);
            var lt     = before.lastIndexOf("<");
            if (lt !== -1) {
                var afterLt  = lineText.slice(lt + 1);
                var tagMatch = /^([a-zA-Z0-9\-]+)/.exec(afterLt);
                if (tagMatch && tagMatch[1]) {
                    selectors.push(tagMatch[1].toLowerCase());
                }
            }
        }

        // deduplicatie
        var seen     = {};
        var filtered = [];
        var k;
        for (k = 0; k < selectors.length; k++) {
            var s = selectors[k];
            if (!s || seen[s]) {
                continue;
            }
            seen[s] = true;
            filtered.push(s);
        }

        return filtered;
    }

    /**
     * Converteer een karakter-index naar {line, ch} (0-based).
     */
    function indexToPos(text, index) {
        if (index < 0) {
            index = 0;
        }
        if (index > text.length) {
            index = text.length;
        }

        var pre   = text.slice(0, index);
        var lines = pre.split("\n");

        var line = lines.length - 1;
        var ch   = lines[lines.length - 1].length;

        return { line: line, ch: ch };
    }

    /**
     * Generieke CSS-zoeker in een documenttekst (CSS of HTML).
     * options.allowedRanges: [{start,end}] voor inline <style>.
     * options.isInline: true als het uit inline <style> komt (alleen voor label).
     */
    function searchCssInDocumentText(text, fullPath, selectors, results, options) {
        options = options || {};
        var allowedRanges = options.allowedRanges || null;
        var isInline      = options.isInline || false;

        if (!text || !selectors || !selectors.length) {
            return;
        }

        function inAllowedRange(idx) {
            if (!allowedRanges || !allowedRanges.length) {
                return true;
            }
            var i;
            for (i = 0; i < allowedRanges.length; i++) {
                var r = allowedRanges[i];
                if (idx >= r.start && idx <= r.end) {
                    return true;
                }
            }
            return false;
        }

        var fileLabelBase = fullPath || "(onbekend)";

        var j;
        for (j = 0; j < selectors.length; j++) {
            var sel = selectors[j];
            var re  = new RegExp(escapeRegExp(sel) + "\\s*[{,]", "g");
            var match;

            while ((match = re.exec(text)) !== null) {
                var idx = match.index;
                if (!inAllowedRange(idx)) {
                    continue;
                }

                var braceIndex = text.indexOf("{", match.index);
                if (braceIndex === -1) {
                    continue;
                }

                // zoek het einde van het blok met { / } depth
                var depth    = 0;
                var pos;
                var endIndex = text.length;

                for (pos = braceIndex; pos < text.length; pos++) {
                    var ch = text.charAt(pos);
                    if (ch === "{") {
                        depth++;
                    } else if (ch === "}") {
                        depth--;
                        if (depth === 0) {
                            endIndex = pos + 1;
                            break;
                        }
                    }
                }

                // beginregel: start van de regel waarin de selector staat
                var selectorLineStart = text.lastIndexOf("\n", match.index);
                if (selectorLineStart === -1) {
                    selectorLineStart = 0;
                } else {
                    selectorLineStart = selectorLineStart + 1;
                }

                var ruleStart = selectorLineStart;
                var ruleText  = text.substring(ruleStart, endIndex);

                var startPos = indexToPos(text, ruleStart);
                var endPos   = indexToPos(text, endIndex);

                results.push({
                    selector:  sel,
                    path:      fullPath,
                    fileLabel: fileLabelBase + (isInline ? " (inline <style>)" : ""),
                    rule:      ruleText,
                    startLine: startPos.line, // 0-based
                    startCh:   startPos.ch,
                    endLine:   endPos.line,   // 0-based (exclusief)
                    endCh:     endPos.ch,
                    isInline:  isInline
                });
            }
        }
    }

    /**
     * Zoek CSS in inline <style> blokken van het actieve HTML-document.
     */
    function searchCssInHtmlDoc(doc, selectors, results) {
        if (!doc || !doc.getText) {
            return;
        }

        var fullPath = doc.file && doc.file.fullPath ? doc.file.fullPath : "(HTML)";
        var htmlText = doc.getText();
        if (!htmlText) {
            return;
        }

        var ranges = [];
        var startIndex = 0;

        while (true) {
            var openIndex = htmlText.indexOf("<style", startIndex);
            if (openIndex === -1) {
                break;
            }

            var openTagEnd = htmlText.indexOf(">", openIndex);
            if (openTagEnd === -1) {
                break;
            }

            var cssStart   = openTagEnd + 1;
            var closeIndex = htmlText.indexOf("</style>", cssStart);
            if (closeIndex === -1) {
                break;
            }

            ranges.push({ start: cssStart, end: closeIndex });

            startIndex = closeIndex + 8; // lengte "</style>"
        }

        if (!ranges.length) {
            return;
        }

        searchCssInDocumentText(htmlText, fullPath, selectors, results, {
            allowedRanges: ranges,
            isInline:      true
        });
    }

    /**
     * Zoek CSS in alle .css / .scss / .less bestanden in het project.
     */
    function searchProjectCssFiles(selectors, results) {
        var deferred = new $.Deferred();

        function cssFilter(file) {
            var fullPath = file.fullPath || "";
            return (/\.css$/i.test(fullPath) ||
                    /\.scss$/i.test(fullPath) ||
                    /\.less$/i.test(fullPath));
        }

        ProjectManager.getAllFiles(cssFilter, true, false)
            .done(function (files) {
                if (!files || !files.length) {
                    deferred.resolve();
                    return;
                }

                var remaining = files.length;

                function doneOne() {
                    remaining--;
                    if (remaining <= 0) {
                        deferred.resolve();
                    }
                }

                var i;
                for (i = 0; i < files.length; i++) {
                    (function (file) {
                        DocumentManager.getDocumentText(file)
                            .done(function (contents) {
                                searchCssInDocumentText(contents, file.fullPath, selectors, results, {
                                    allowedRanges: null,
                                    isInline:      false
                                });
                            })
                            .always(function () {
                                doneOne();
                            });
                    }(files[i]));
                }
            })
            .fail(function (err) {
                deferred.reject(err);
            });

        return deferred.promise();
    }

    /**
     * Open bestand en ga naar de opgegeven regel (1-based).
     */
    function openFileAt(fullPath, line) {
        if (!fullPath) {
            return;
        }

        CommandManager
            .execute(Commands.CMD_ADD_TO_WORKINGSET_AND_OPEN, { fullPath: fullPath })
            .done(function () {
                var editor = EditorManager.getCurrentFullEditor() || EditorManager.getActiveEditor();
                if (!editor) {
                    return;
                }
                var l = (line > 0 ? line - 1 : 0);
                editor.setCursorPos({ line: l, ch: 0 });
                if (editor.centerOnCursor) {
                    editor.centerOnCursor();
                }
            });
    }

    /**
     * Schrijf (vervang) één CSS-regel in het achterliggende document
     * en update de bewaarde range (zodat vervolg-edits correct blijven).
     * Voor niet-HTML-bestanden doen we meteen een doc.save(), zodat
     * Live Preview externe CSS ook direct oppakt.
     */
    function replaceRuleInDoc(idx, newText, options) {
        options = options || {};
        var rescan = !!options.rescan;

        if (!lastResults || idx < 0 || idx >= lastResults.length) {
            return;
        }

        var r = lastResults[idx];
        if (!r || !r.path) {
            return;
        }

        var from = { line: r.startLine, ch: r.startCh };
        var to   = { line: r.endLine,   ch: r.endCh   };

        DocumentManager.getDocumentForPath(r.path)
            .done(function (doc) {
                if (!doc) {
                    return;
                }

                // nieuwe eindpositie berekenen op basis van newText
                var lines = newText.split("\n");
                var newEndLine;
                var newEndCh;

                if (lines.length === 1) {
                    newEndLine = r.startLine;
                    newEndCh   = r.startCh + lines[0].length;
                } else {
                    newEndLine = r.startLine + lines.length - 1;
                    newEndCh   = lines[lines.length - 1].length;
                }

                if (typeof doc.batchOperation === "function") {
                    doc.batchOperation(function () {
                        doc.replaceRange(newText, from, to);
                    });
                } else {
                    doc.replaceRange(newText, from, to);
                }

                // range in onze cache bijwerken
                r.rule    = newText;
                r.endLine = newEndLine;
                r.endCh   = newEndCh;

                // Voor niet-HTML-bestanden direct saven → Live Preview pakt CSS op
                if (!/\.html?$/i.test(r.path) && typeof doc.save === "function") {
                    doc.save();
                }

                // Live Preview krijgt document-wijzigingen sowieso mee;
                // alleen bij rescan het hele panel opnieuw opbouwen.
                if (rescan) {
                    updateFromActiveEditor();
                }
            })
            .fail(function (err) {
                console.error("Kan document niet openen voor schrijven:", err);
            });
    }

    /**
     * Label formatteren voor de locatie-link.
     * Inline: "index.html (inline)"
     * Extern: "images / styles.css"
     */
    function formatLocationLabel(r) {
        var fullPath = r.path || "";
        var relPath  = fullPath;

        var projectRoot = ProjectManager.getProjectRoot();
        if (projectRoot && projectRoot.fullPath &&
            fullPath.indexOf(projectRoot.fullPath) === 0) {
            relPath = fullPath.substring(projectRoot.fullPath.length);
        }

        var isInline = !!r.isInline;

        if (isInline) {
            var fileName = relPath.replace(/^.*\//, "");
            return fileName + " (inline)";
        }

        var lastSlash = relPath.lastIndexOf("/");
        if (lastSlash > 0) {
            var folder   = relPath.substring(0, lastSlash);
            var fileName = relPath.substring(lastSlash + 1);
            return folder + " / " + fileName;
        }

        return relPath || "(onbekend)";
    }

        /**
     * Toon resultaten in het panel, met bewerkbare textareas.
     */
    function renderResults(selectors, inlineInfoText, results) {
        if (!$content) {
            return;
        }

        lastResults = results || [];

        if (!selectors || !selectors.length) {
            $content.text((inlineInfoText || "") + "Geen selectors gevonden.");
            return;
        }

        if (!results || !results.length) {
            $content.text(
                (inlineInfoText || "") +
                "Geen CSS-regels gevonden voor selectors: " +
                selectors.join(", ")
            );
            return;
        }

        var html = "";

        if (inlineInfoText) {
            html += "<div style='margin-bottom:6px; font-family:monospace; font-size:11px; white-space:pre-wrap;'>";
            html += escapeHtml(inlineInfoText);
            html += "</div>";
        }

        var i;
        for (i = 0; i < results.length; i++) {
            var r            = results[i];
            var displayLine  = (r.startLine || 0) + 1;
            var locationText = formatLocationLabel(r);

            html += "<div class='css-result' data-idx='" + i + "' " +
                    "style='margin-bottom:8px; padding-top:4px; border-top:1px solid #ddd;'>";

            html += "<div class='css-location' " +
                    "style='margin-bottom:3px; font-size:11px;'>";

            // Voorbeeld:
            // Inline  : <strong>#page</strong> <span style="color:#91cc41">:20</span> index.html (inline)
            // Extern  : <strong>#page</strong> <span style="color:#91cc41">:20</span> images / styles.css
            html += "<div>" +
                    "<strong>" + escapeHtml(r.selector) + "</strong> " +
                    "<span style='color:#91cc41'>:" + displayLine + "</span> " +
                    "<a href='#' class='css-jump' data-idx='" + i + "'" +
                    " style='text-decoration:none; color:inherit;'>" +
                    escapeHtml(locationText) +
                    "</a>" +
                    "</div>";

            html += "</div>";

            html += "<textarea class='css-rule-editor' data-idx='" + i + "'" +
                    " style='width:100%; box-sizing:border-box; min-height:3em;" +
                    " overflow:hidden; resize:none; font-family:monospace; font-size:11px;'>" +
                    escapeHtml(r.rule) +
                    "</textarea>";

            html += "</div>";
        }

        $content.html(html);

        // textareas in eerste instantie op inhoudshoogte zetten
        $content.find("textarea.css-rule-editor").each(function () {
            autoResize($(this));
        });
    }


    /**
     * Combineer inline info + CSS-zoekresultaten.
     */
    function findCssRules(selectors, inlineInfoText, htmlDoc) {
        if (!$content) {
            return;
        }

        if (!selectors || !selectors.length) {
            $content.text(
                (inlineInfoText || "") +
                "Geen class/id/tag-selector gevonden; er wordt niet naar CSS-bestanden gezocht."
            );
            return;
        }

        var results = [];

        // Inline <style> in het actieve HTML-bestand
        if (htmlDoc) {
            searchCssInHtmlDoc(htmlDoc, selectors, results);
        }

        // Alle project-CSS-bestanden
        searchProjectCssFiles(selectors, results)
            .done(function () {
                renderResults(selectors, inlineInfoText, results);
            })
            .fail(function (err) {
                var msg = (inlineInfoText || "") +
                          "Fout bij zoeken in projectbestanden: " +
                          (err && err.toString ? err.toString() : err);
                $content.text(msg);
            });
    }

    /**
     * Lees actieve editor en werk panel bij.
     */
    function updateFromActiveEditor() {
        if (!panel || !panel.isVisible()) {
            return;
        }
        if (!$content) {
            return;
        }

        var editor = EditorManager.getActiveEditor();
        if (!editor) {
            $content.text("Geen actieve editor.");
            return;
        }

        var doc = editor.document;
        if (!doc || !doc.file || !doc.file.fullPath) {
            $content.text("Geen bestand gekoppeld.");
            return;
        }

        var fullPath = doc.file.fullPath;

        if (!/\.html?$/i.test(fullPath)) {
            $content.text(
                "Deze inspector werkt op HTML-bestanden.\n" +
                "Huidig bestand: " + fullPath
            );
            return;
        }

        var pos       = editor.getCursorPos();
        var lineText  = doc.getLine(pos.line) || "";
        var selectors = detectSelectors(lineText, pos.ch);

        // inline style="..."
        var inlineMatch = /style\s*=\s*("([^"]*)"|'([^']*)')/.exec(lineText);
        var inlineValue = "";
        if (inlineMatch) {
            inlineValue = inlineMatch[2] || inlineMatch[3] || "";
            inlineValue = inlineValue.trim();
        }

        if (!selectors.length && !inlineValue) {
            $content.text("Geen class/id/tag of inline style gevonden op deze regel.");
            return;
        }

        var inlineInfoText = "";
        if (inlineValue) {
            inlineInfoText =
                "Inline style op deze regel:\n" +
                inlineValue + "\n\n";
        }

        $content.text(
            (inlineInfoText || "") +
            "Zoeken naar CSS-regels voor selectors: " +
            (selectors.length ? selectors.join(", ") : "(geen)") +
            " …"
        );

        findCssRules(selectors, inlineInfoText, doc);
    }

    function onCursorActivity() {
        if (!panel || !panel.isVisible()) {
            return;
        }
        if (updateTimer) {
            window.clearTimeout(updateTimer);
        }
        updateTimer = window.setTimeout(updateFromActiveEditor, 200);
    }

    function attachToEditor(editor) {
        if (currentEditor === editor) {
            return;
        }

        if (currentEditor && currentEditor.off) {
            currentEditor.off("cursorActivity", onCursorActivity);
        }

        currentEditor = editor;

        if (currentEditor && currentEditor.on) {
            currentEditor.on("cursorActivity", onCursorActivity);
            updateFromActiveEditor();
        }
    }

    function createPanel() {
        if (panel) {
            return;
        }

        var panelHtml =
            "<div id='css-active-line-panel' class='css-active-line-panel bottom-panel'>" +
            "  <div class='toolbar simple-toolbar-layout'>" +
            "    <span class='title'>CSS voor actieve HTML-regel (inline + project CSS)</span>" +
            "  </div>" +
            "  <div class='css-output' style='overflow:auto; padding:4px;'></div>" +
            "</div>";

        $panel   = $(panelHtml);
        panel    = WorkspaceManager.createBottomPanel(EXTENSION_ID + ".panel", $panel, 200);
        $content = $panel.find(".css-output");
        $content.text("Panel geladen. Open een HTML-bestand en zet de cursor op een element.");

        // Klik op bestandslink: naar bestand springen
        $content.on("click", ".css-jump", function (e) {
            e.preventDefault();
            var idx  = parseInt($(this).attr("data-idx"), 10);
            var info = lastResults[idx];
            if (!info) {
                return;
            }
            openFileAt(info.path, (info.startLine || 0) + 1);
        });

        // Live update: bij elke wijziging in de textarea de echte CSS in het document vervangen
        // (waardoor Live Preview ook direct mee ververst)
        $content.on("input", "textarea.css-rule-editor", function () {
            var $ta = $(this);
            autoResize($ta);

            var idx = parseInt($ta.attr("data-idx"), 10);
            if (isNaN(idx)) {
                return;
            }

            var newText = $ta.val();
            replaceRuleInDoc(idx, newText, { rescan: false });
        });
    }

    /**
     * Update toolbar icoon op basis van zichtbaarheid van het panel.
     */
    function updateToolbarIcon() {
        var $btn = $("#toolbar-css-inspector");
        if (!$btn || !$btn.length) {
            return;
        }

        if (panel && typeof panel.isVisible === "function" && panel.isVisible()) {
            $btn.addClass("active");
        } else {
            $btn.removeClass("active");
        }
    }

    function setPanelVisible(visible) {
        createPanel();
        if (!panel) {
            return;
        }

        if (visible) {
            panel.show();
            updateFromActiveEditor();
        } else {
            panel.hide();
        }

        // Icon-status bijwerken
        updateToolbarIcon();
    }

    function togglePanel() {
        createPanel();
        if (!panel) {
            return;
        }

        if (panel.isVisible()) {
            setPanelVisible(false);
        } else {
            setPanelVisible(true);
        }
    }

    AppInit.appReady(function () {
        CommandManager.register("CSS voor actieve HTML-regel", CMD_TOGGLE_PANEL, togglePanel);

        // Niet meer toevoegen aan het View-menu:
        // var viewMenu = Menus.getMenu(Menus.AppMenuBar.VIEW_MENU);
        // if (viewMenu) {
        //     viewMenu.addMenuItem(CMD_TOGGLE_PANEL);
        // }

        EditorManager.on("activeEditorChange", function (event, newEditor) {
            attachToEditor(newEditor);
        });

        attachToEditor(EditorManager.getActiveEditor());

        // Toolbar-knop voor CSS inspector
        var $buttonsBar = $("#plugin-icons-bar .buttons");
        if ($buttonsBar && $buttonsBar.length) {
            // Pad naar de sprite in je extensiemap
            var spriteUrl = require.toUrl("css-inspector-sprite.svg");

            // CSS voor de knop (sprite 24x48: boven = inactief, onder = actief)
var css =
    "#toolbar-css-inspector {" +
    " display:inline-block;" +
    " width:24px !important;" +
    " height:24px !important;" +
    " padding:0 !important;" +
    " margin:0;" +
    " background-image:url('" + spriteUrl + "');" +
    " background-repeat:no-repeat;" +
    " background-size:24px 48px;" +   // expliciet 24x48
    " background-position:0 0;" +     // bovenste 24x24 (inactief)
    " }" +
    "#toolbar-css-inspector.active {" +
    " background-position:0 -24px;" + // onderste 24x24 (actief)
    " }";

            $("<style type='text/css'>")
                .text(css)
                .appendTo("head");

            // Linkelement toevoegen na het laatste element in de buttons-bar
            var $btn = $("<a id='toolbar-css-inspector' href='#' title='CSS inspector' class=''></a>");
            $buttonsBar.append($btn);

            // Klik bestuurt togglePanel()
            $btn.on("click", function (e) {
                e.preventDefault();
                togglePanel();
            });

            // Initiële status van het icoon
            updateToolbarIcon();
        }
    });
});
