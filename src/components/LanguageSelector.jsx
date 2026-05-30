import React, { useState, useEffect, useRef } from 'react';
import { Globe, Search, ChevronDown, Check, X } from 'lucide-react';

const LANGUAGES = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'es', name: 'Spanish', nativeName: 'Español' },
  { code: 'fr', name: 'French', nativeName: 'Français' },
  { code: 'de', name: 'German', nativeName: 'Deutsch' },
  { code: 'it', name: 'Italian', nativeName: 'Italiano' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português' },
  { code: 'ru', name: 'Russian', nativeName: 'Русский' },
  { code: 'zh-CN', name: 'Chinese (Simplified)', nativeName: '简体中文' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語' },
  { code: 'ko', name: 'Korean', nativeName: '한국어' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు' },
  { code: 'tr', name: 'Turkish', nativeName: 'Türkçe' },
  { code: 'nl', name: 'Dutch', nativeName: 'Nederlands' },
  { code: 'pl', name: 'Polish', nativeName: 'Polski' },
  { code: 'uk', name: 'Ukrainian', nativeName: 'Українська' },
  { code: 'vi', name: 'Vietnamese', nativeName: 'Tiếng Việt' },
  { code: 'th', name: 'Thai', nativeName: 'ไทย' },
  { code: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia' },
  { code: 'sw', name: 'Swahili', nativeName: 'Kiswahili' },
  { code: 'he', name: 'Hebrew', nativeName: 'עברית' },
  { code: 'fa', name: 'Persian', nativeName: 'فارسی' }
];

export default function LanguageSelector() {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeLang, setActiveLang] = useState('en');
  const [isTranslating, setIsTranslating] = useState(false);
  const [translationQueuedCount, setTranslationQueuedCount] = useState(0);
  
  const dropdownRef = useRef(null);
  const pendingTranslations = useRef(new Set());
  const translationCache = useRef({});
  const queueTimeout = useRef(null);
  const queueList = useRef([]);
  const isApplyingTranslationsRef = useRef(false);

  // On mount: Load active language preference and the pre-loaded translation caches
  useEffect(() => {
    const saved = localStorage.getItem('medcore_lang') || 'en';
    setActiveLang(saved);

    // Warm up the translation cache from localStorage
    LANGUAGES.forEach(lang => {
      if (lang.code === 'en') return;
      try {
        const cached = localStorage.getItem(`medcore_ai_translations_${lang.code}`);
        if (cached) {
          translationCache.current[lang.code] = JSON.parse(cached);
        } else {
          translationCache.current[lang.code] = {};
        }
      } catch (err) {
        translationCache.current[lang.code] = {};
      }
    });

    // Close dropdown on click outside
    const handleOutsideClick = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, []);

  // Reset search query when dropdown closes
  useEffect(() => {
    if (!isOpen) {
      setSearchQuery('');
    }
  }, [isOpen]);

  // Tree walker routine to extract text nodes, excluding non-readable elements
  const walkTree = (root, callback) => {
    if (!root) return;
    const nodeType = root.nodeType;
    if (nodeType === 3) { // TEXT_NODE
      callback(root);
      return;
    }
    if (nodeType === 1) { // ELEMENT_NODE
      const tagName = root.tagName.toUpperCase();
      if (
        tagName === 'SCRIPT' || 
        tagName === 'STYLE' || 
        tagName === 'NOSCRIPT' || 
        tagName === 'TEXTAREA' ||
        tagName === 'CODE' ||
        tagName === 'INPUT' ||
        tagName === 'SELECT' ||
        tagName === 'IFRAME' ||
        root.id === 'website-language-selector' ||
        root.id === 'ai-trans-badge' ||
        root.hasAttribute('data-no-translate') ||
        root.classList?.contains('no-translate')
      ) {
        return;
      }
      
      let child = root.firstChild;
      while (child) {
        walkTree(child, callback);
        child = child.nextSibling;
      }
    }
  };

  // Traverses the DOM and applies/translates text elements dynamically
  const applyAllTranslations = (langCode) => {
    if (isApplyingTranslationsRef.current) return;
    isApplyingTranslationsRef.current = true;

    try {
      if (langCode === 'en') {
        walkTree(document.body, (node) => {
          if (node._original_text !== undefined && node.nodeValue !== node._original_text) {
            node.nodeValue = node._original_text;
          }
        });
        return;
      }

      const cache = translationCache.current[langCode] || {};
      const targetLangName = LANGUAGES.find(l => l.code === langCode)?.name || 'Spanish';
      const toTranslate = [];

      walkTree(document.body, (node) => {
        const currentVal = node.nodeValue || '';
        
        // Keep track of the original English text
        if (node._original_text !== undefined) {
          const expectedTranslated = cache[node._original_text];
          if (expectedTranslated && currentVal === expectedTranslated) {
            return;
          }
          
          // If React's Virtual DOM updated this node with different text content
          if (expectedTranslated && currentVal !== expectedTranslated && currentVal !== node._original_text) {
            node._original_text = currentVal;
          }
        } else {
          node._original_text = currentVal;
        }

        const originalText = node._original_text.trim();
        if (!originalText || originalText.length < 2) return;
        if (/^\d+$/.test(originalText)) return; // skip naked digits
        if (/^[^\w\s\d]+$/.test(originalText)) return; // skip pure symbols

        if (cache[originalText]) {
          const translatedVal = node._original_text.replace(originalText, cache[originalText]);
          if (node.nodeValue !== translatedVal) {
            node.nodeValue = translatedVal;
          }
        } else {
          // Queue this text node for batch translating
          if (!pendingTranslations.current.has(originalText)) {
            toTranslate.push(originalText);
          }
        }
      });

      if (toTranslate.length > 0) {
        queueTranslationsForBatch(toTranslate, langCode, targetLangName);
      }
    } finally {
      // Clear flag asynchronously to allow browser layout to settle down first
      setTimeout(() => {
        isApplyingTranslationsRef.current = false;
      }, 60);
    }
  };

  // Debounces and gathers translating items to avoid multiple redundant API calls
  const queueTranslationsForBatch = (texts, langCode, targetLangName) => {
    texts.forEach(t => {
      if (!pendingTranslations.current.has(t)) {
        pendingTranslations.current.add(t);
        queueList.current.push({ text: t, langCode, targetLangName });
      }
    });

    if (queueTimeout.current) clearTimeout(queueTimeout.current);
    queueTimeout.current = setTimeout(() => {
      const itemsToProcess = [...queueList.current];
      queueList.current = [];
      if (itemsToProcess.length > 0) {
        triggerBatchTranslation(itemsToProcess, langCode, targetLangName);
      }
    }, 400);
  };

  // Performs translation request to Gemini server endpoint sequentially in small batches
  const triggerBatchTranslation = async (items, langCode, targetLangName) => {
    const uniqueTexts = [...new Set(items.map(item => item.text))].filter(
      text => !translationCache.current[langCode]?.[text]
    );

    if (uniqueTexts.length === 0) return;

    setIsTranslating(true);
    setTranslationQueuedCount(prev => prev + uniqueTexts.length);

    // Split batches to size of 20 to operate quickly and avoid model content caps
    const chunkSize = 20;
    for (let i = 0; i < uniqueTexts.length; i += chunkSize) {
      const chunk = uniqueTexts.slice(i, i + chunkSize);
      try {
        const response = await fetch('/api/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ texts: chunk, targetLanguage: targetLangName })
        });
        const data = await response.json();
        if (data.success && data.translations) {
          if (!translationCache.current[langCode]) {
            translationCache.current[langCode] = {};
          }
          chunk.forEach((engText, index) => {
            const translatedText = data.translations[index];
            if (translatedText) {
              translationCache.current[langCode][engText] = translatedText;
            }
          });
          
          // Save output to local cache store
          localStorage.setItem(`medcore_ai_translations_${langCode}`, JSON.stringify(translationCache.current[langCode]));
          
          // Immediately apply translations
          applyAllTranslations(langCode);
        }
      } catch (err) {
        console.error("[Ai Translation Client] API lookup error:", err);
      } finally {
        setTranslationQueuedCount(prev => Math.max(0, prev - chunk.length));
      }
    }
    setIsTranslating(false);
  };

  // Effect to manage active observers and execute transitions reactively
  useEffect(() => {
    applyAllTranslations(activeLang);

    if (activeLang === 'en') return;

    // React components are highly dynamic. MutationObserver catches content swaps.
    const observer = new MutationObserver((mutations) => {
      if (isApplyingTranslationsRef.current) return;
      let shouldTranslate = false;
      for (const mutation of mutations) {
        if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
          for (const node of mutation.addedNodes) {
            // Bypass element translation widgets
            if (
              node.id === 'website-language-selector' || 
              node.id === 'ai-trans-badge' ||
              (node.classList && (node.classList.contains('no-translate') || node.hasAttribute('data-no-translate')))
            ) {
              continue;
            }
            shouldTranslate = true;
            break;
          }
        } else if (mutation.type === 'characterData') {
          shouldTranslate = true;
        }
      }

      if (shouldTranslate) {
        applyAllTranslations(activeLang);
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true
    });

    return () => {
      observer.disconnect();
    };
  }, [activeLang]);

  // Invoked upon user selecting a language from dropdown menu
  const handleSelectLanguage = (langCode) => {
    localStorage.setItem('medcore_lang', langCode);
    setActiveLang(langCode);
    setIsOpen(false);
  };

  const selectedLangObj = LANGUAGES.find(l => l.code === activeLang) || LANGUAGES[0];

  // Filter languages list based on search term
  const filteredLanguages = LANGUAGES.filter(l => 
    l.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
    l.nativeName.toLowerCase().includes(searchQuery.toLowerCase()) ||
    l.code.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="relative inline-flex text-left items-center self-center animate-fade-in" ref={dropdownRef} id="website-language-selector">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-2 px-3 h-[34px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-2xs text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/80 cursor-pointer transition-all self-center"
        id="btn-lang-selector-toggle"
      >
        <Globe className="w-3.5 h-3.5 text-blue-500 dark:text-teal-400 shrink-0" />
        <span className="truncate max-w-[90px]">{selectedLangObj.nativeName} ({selectedLangObj.code.toUpperCase()})</span>
        <ChevronDown className={`w-3 h-3 text-slate-400 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-1.5 w-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl z-50 flex flex-col overflow-hidden animate-fade-in">
          {/* Search bar inside popover with outstanding outlines, custom clear action */}
          <div className="p-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/30">
            <div className="relative flex items-center bg-white dark:bg-slate-950 border border-slate-250 dark:border-slate-850 rounded-lg shadow-2xs px-2 py-1.5 focus-within:ring-2 focus-within:ring-indigo-500/20 focus-within:border-indigo-500 dark:focus-within:border-teal-500 transition-all">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0 mr-1.5" />
              <input
                type="text"
                placeholder="Search language..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-transparent text-xs text-slate-800 dark:text-slate-100 border-none outline-none focus:ring-0 placeholder-slate-400 p-0"
                autoFocus
                id="lang-search-input"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="p-0.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-450 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  id="btn-clear-lang-search"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Languages selection list */}
          <div className="max-h-60 overflow-y-auto py-1 scrollbar-thin scrollbar-thumb-slate-200">
            {filteredLanguages.length > 0 ? (
              filteredLanguages.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => handleSelectLanguage(lang.code)}
                  className={`w-full flex items-center justify-between px-3 py-2 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/65 transition-colors cursor-pointer ${activeLang === lang.code ? 'bg-blue-50/55 dark:bg-teal-950/25 font-bold text-blue-600 dark:text-teal-400' : ''}`}
                  id={`lang-option-${lang.code}`}
                >
                  <div className="flex flex-col min-w-0 pr-1">
                    <span className="truncate leading-none">{lang.nativeName}</span>
                    <span className="text-[10px] text-slate-450 mt-0.5 truncate">{lang.name}</span>
                  </div>
                  {activeLang === lang.code && (
                    <Check className="w-3.5 h-3.5 text-blue-600 dark:text-teal-400 shrink-0 ml-1" />
                  )}
                </button>
              ))
            ) : (
              <div className="px-3 py-4 text-center text-xs text-slate-400">
                No matching languages found
              </div>
            )}
          </div>
        </div>
      )}

      {/* Floating Sparkles indicator displaying AI translation state feedback */}
      {activeLang !== 'en' && (
        <div 
          id="ai-trans-badge" 
          className="fixed bottom-4 right-4 bg-slate-900 border border-slate-700 rounded-full px-4 py-2 flex items-center gap-2 shadow-2xl z-50 select-none font-sans no-translate"
          data-no-translate="true"
        >
          <span className="flex h-2 w-2 relative">
            <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${isTranslating ? 'bg-indigo-400' : 'bg-emerald-400'}`}></span>
            <span className={`relative inline-flex rounded-full h-2 w-2 ${isTranslating ? 'bg-indigo-500' : 'bg-emerald-500'}`}></span>
          </span>
          <span className="text-[10px] font-mono font-bold text-slate-300">
            {isTranslating ? (
              <span className="text-teal-300 flex items-center gap-1">
                🪄 Translating: {translationQueuedCount} phrases...
              </span>
            ) : (
              <span>Google AI Translated: {selectedLangObj.name}</span>
            )}
          </span>
        </div>
      )}
    </div>
  );
}
