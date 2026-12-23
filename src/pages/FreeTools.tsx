import React, { useState, useEffect, useMemo, useRef } from 'react';
import { CopyButton } from '@mantine/core';
import {
    IconPhoto,
    IconDownload,
    IconUpload,
    IconCopy,
    IconCut,
    IconCheck,
    IconPalette,
    IconLink,
    IconFileSpreadsheet,
    IconFileZip
} from '@tabler/icons-react';
import type { Icon as TablerIcon } from '@tabler/icons-react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { compressImage, CompressedImage } from '../utils/imageCompression';
import {
    getToolFromLocation,
    splitIntoThread,
    buildUtmUrl,
    getResizerSize,
    formatKb,
    FreeTool,
    ImageSize,
} from '../utils/freeTools';
import analyticsService from '../services/analyticsService';
import SEO from '../components/SEO';
import PublicHeader from '../components/landing/PublicHeader';
import PublicFooter from '../components/landing/PublicFooter';
import './FreeTools.css';

// Fixed origin so prerendered canonical tags never point at localhost or the dev host
const BASE_URL = 'https://sidecar.bz';
const OG_IMAGE = `${BASE_URL}/og-image.png`;

type ResizerFormat = 'square' | 'portrait' | 'story' | 'custom';
type FitMode = 'cover' | 'contain';
type SplitLength = '500' | '280' | '140';

interface SeoEntry {
    title: string;
    description: string;
    keywords: string;
    url: string;
}

interface Point {
    x: number;
    y: number;
}

interface UtmState {
    url: string;
    source: string;
    medium: string;
    campaign: string;
    term: string;
    content: string;
}

interface UtmFieldDef {
    field: keyof UtmState;
    label: string;
    placeholder: string;
    required?: boolean;
    type?: string;
}

interface ToolInfo {
    id: FreeTool;
    name: string;
    description: string;
}

interface ChoiceOption<T extends string> {
    label: string;
    value: T;
}

/** [label, text] pair for one guide step. */
type GuideStep = [string, string];

const SEO_DATA: Record<FreeTool, SeoEntry> = {
    'resizer': {
        title: "Free Image Resizer for Instagram & Threads",
        description: "Resize, crop, and format images for Instagram posts, stories, and Threads. Free online image resizer with custom dimensions and background colors.",
        keywords: "image resizer, instagram resizer, crop image, social media image tool, instagram post size, threads app image size",
        url: `${BASE_URL}/image-resizer`,
    },
    'thread-creator': {
        title: "Free Thread Splitter & Viewer",
        description: "Split long text into perfect threads for Threads and Twitter (X). Preview how your thread will look before posting. Automatically numbers posts.",
        keywords: "thread splitter, twitter thread maker, threads app tool, text splitter, thread preview, social media writing tool",
        url: `${BASE_URL}/thread-creator`,
    },
    'colors': {
        title: "Free Color Palette Generator from Image",
        description: "Extract beautiful color palettes and hex codes from any image. Perfect for creators looking to match their aesthetic or find brand colors.",
        keywords: "color palette generator, image to hex, color picker, brand colors, extract colors from image, hex code finder",
        url: `${BASE_URL}/color-extractor`,
    },
    'utm': {
        title: "Free UTM Builder for Tracking Links",
        description: "Generate UTM tracking links for your marketing campaigns. Track sources, mediums, and campaigns easily with our free URL builder.",
        keywords: "utm builder, google analytics url builder, tracking link generator, campaign url builder, marketing tools",
        url: `${BASE_URL}/utm-builder`,
    },
    'compressor': {
        title: "Free Image Compressor for Social Media",
        description: "Compress images to fit platform limits. Reduce image file size for Bluesky (1MB), Twitter, and other social media platforms while maintaining quality.",
        keywords: "image compressor, reduce image size, compress image for bluesky, social media image optimizer, reduce file size",
        url: `${BASE_URL}/image-compressor`,
    }
};

const TOOL_ICONS: Record<FreeTool, TablerIcon> = {
    'resizer': IconPhoto,
    'thread-creator': IconCut,
    'colors': IconPalette,
    'utm': IconLink,
    'compressor': IconFileZip,
};

const getSeoData = (pathname: string, activeTool: FreeTool): SeoEntry => {
    // /tools keeps the resizer copy but its own canonical URL
    if (pathname === '/tools') return { ...SEO_DATA.resizer, url: `${BASE_URL}/tools` };
    const routeTool = getToolFromLocation(pathname, '');
    return (routeTool && SEO_DATA[routeTool]) || SEO_DATA[activeTool] || SEO_DATA.resizer;
};

const toHex = (value: number): string => value.toString(16).padStart(2, '0');

// Downloads a data URL (or any href) as a file
const downloadHref = (href: string, fileName: string): void => {
    const link = document.createElement('a');
    link.href = href;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
};

export interface UploadAreaProps {
    id: string;
    buttonLabel: string;
    hint: string;
    accept: string;
    fileName?: string;
    onFile: (file: File | null) => void;
}

/** File picker styled as a drop area. The native input stays keyboard focusable. */
const UploadArea = ({ id, buttonLabel, hint, accept, fileName, onFile }: UploadAreaProps): JSX.Element => (
    <div className="ft-drop">
        <IconUpload size={28} className="ft-drop-icon" aria-hidden="true" />
        <label htmlFor={id} className="sc-btn sc-btn-primary ft-upload">{buttonLabel}</label>
        <input
            id={id}
            type="file"
            accept={accept}
            className="sc-sr-only"
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                onFile(e.target.files?.[0] || null);
                e.target.value = ''; // let the same file be picked again
            }}
        />
        <p className="ft-note">{fileName || hint}</p>
    </div>
);

export interface ChoiceGroupProps<T extends string> {
    legend: string;
    value: T;
    options: ChoiceOption<T>[];
    onChange: (value: T) => void;
}

/** Labeled group of toggle buttons. */
const ChoiceGroup = <T extends string>({ legend, value, options, onChange }: ChoiceGroupProps<T>): JSX.Element => (
    <fieldset className="ft-field">
        <legend className="sc-label">{legend}</legend>
        <div className="sc-seg ft-seg">
            {options.map((option) => (
                <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}>
                    {option.label}
                </button>
            ))}
        </div>
    </fieldset>
);

export interface CopyActionProps {
    value: string;
    label: string;
    copiedLabel: string;
    small?: boolean;
    primary?: boolean;
    disabled?: boolean;
}

const CopyAction = ({ value, label, copiedLabel, small = false, primary = false, disabled = false }: CopyActionProps): JSX.Element => (
    <CopyButton value={value}>
        {({ copied, copy }) => (
            <button
                type="button"
                className={`sc-btn${small ? ' sc-btn-sm' : ''}${primary ? ' sc-btn-primary' : ''}`}
                onClick={copy}
                disabled={disabled}
            >
                {copied ? <IconCheck size={16} aria-hidden="true" /> : <IconCopy size={16} aria-hidden="true" />}
                {copied ? copiedLabel : label}
            </button>
        )}
    </CopyButton>
);

export interface GuideProps {
    title: string;
    intro: string;
    steps: GuideStep[];
    ordered?: boolean;
    subTitle?: string;
    subText?: string;
}

/** SEO how-to copy shown under each tool. */
const Guide = ({ title, intro, steps, ordered = true, subTitle, subText }: GuideProps): JSX.Element => {
    const List = ordered ? 'ol' : 'ul';
    return (
        <section className="ft-guide">
            <h2 className="ft-h2">{title}</h2>
            <p className="ft-muted">{intro}</p>
            <List className="ft-steps">
                {steps.map(([label, text]) => (
                    <li key={label}><b>{label}</b>: {text}</li>
                ))}
            </List>
            {subTitle && <h3 className="ft-h3">{subTitle}</h3>}
            {subText && <p className="ft-muted">{subText}</p>}
        </section>
    );
};

const FreeTools = (): JSX.Element => {
    const { t } = useTranslation();
    const location = useLocation();
    const [activeTool, setActiveTool] = useState<FreeTool>('resizer');

    // Route or hash preselects a tool (e.g. /utm-builder or /tools#utm)
    useEffect(() => {
        const tool = getToolFromLocation(location.pathname, location.hash);
        if (tool) setActiveTool(tool);
    }, [location]);

    useEffect(() => {
        analyticsService.trackPageView('Free Tools', location.pathname);
    }, [location.pathname]);

    // --- Image Resizer State ---
    const [imageFile, setImageFile] = useState<File | null>(null);
    const [imageSrc, setImageSrc] = useState<string | null>(null);
    const [format, setFormat] = useState<ResizerFormat>('square'); // square, portrait, story, custom
    const [customSize, setCustomSize] = useState<ImageSize>({ width: 1080, height: 1080 });
    const [fitMode, setFitMode] = useState<FitMode>('cover'); // cover, contain
    const [backgroundColor, setBackgroundColor] = useState<string>('#000000');
    const [zoom, setZoom] = useState<number>(1);
    const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
    const [isDragging, setIsDragging] = useState<boolean>(false);
    const [lastPointer, setLastPointer] = useState<Point>({ x: 0, y: 0 });
    const [resizerError, setResizerError] = useState<string>('');
    const canvasRef = useRef<HTMLCanvasElement>(null);

    // --- Thread Creator State ---
    const [threadContent, setThreadContent] = useState<string>('');
    const [splitLength, setSplitLength] = useState<SplitLength>('500');
    const threadPosts = useMemo((): string[] => splitIntoThread(threadContent, Number(splitLength)), [threadContent, splitLength]);

    // --- Color Extractor State ---
    const [paletteImage, setPaletteImage] = useState<File | null>(null);
    const [paletteImageSrc, setPaletteImageSrc] = useState<string | null>(null);
    const [extractedColors, setExtractedColors] = useState<string[]>([]);
    const [paletteError, setPaletteError] = useState<string>('');
    const paletteCanvasRef = useRef<HTMLCanvasElement>(null);

    // --- UTM Builder State ---
    const [utmParams, setUtmParams] = useState<UtmState>({ url: '', source: '', medium: '', campaign: '', term: '', content: '' });
    const generatedUtm = buildUtmUrl(utmParams);

    // --- Image Compressor State ---
    const [compressorFile, setCompressorFile] = useState<File | null>(null);
    const [compressorImageSrc, setCompressorImageSrc] = useState<string | null>(null);
    const [compressorResult, setCompressorResult] = useState<CompressedImage | null>(null);
    const [targetSize, setTargetSize] = useState<number>(1024); // KB
    const [compressing, setCompressing] = useState<boolean>(false);
    const [compressError, setCompressError] = useState<string>('');

    // --- Image Resizer Logic ---
    useEffect(() => {
        if (!imageFile) return undefined;
        const url = URL.createObjectURL(imageFile);
        setImageSrc(url);
        setResizerError('');
        // Reset transformations on new image
        setZoom(1);
        setPan({ x: 0, y: 0 });
        return () => URL.revokeObjectURL(url);
    }, [imageFile]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!imageSrc || !canvas) return;

        const img = new window.Image();
        img.onload = (): void => {
            const { width, height } = getResizerSize(format, customSize);
            const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
            canvas.width = width;
            canvas.height = height;

            ctx.fillStyle = backgroundColor;
            ctx.fillRect(0, 0, width, height);

            const baseScale = fitMode === 'cover'
                ? Math.max(width / img.width, height / img.height)
                : Math.min(width / img.width, height / img.height);
            const drawWidth = img.width * baseScale * zoom;
            const drawHeight = img.height * baseScale * zoom;

            // Center + pan
            const offsetX = (width - drawWidth) / 2 + pan.x;
            const offsetY = (height - drawHeight) / 2 + pan.y;
            ctx.drawImage(img, offsetX, offsetY, drawWidth, drawHeight);
        };
        img.onerror = (): void => {
            console.error('Image resizer: could not load the selected image');
            setResizerError(t('tools.errors.imageLoad', "We couldn't open that image. Try a PNG or JPEG file."));
        };
        img.src = imageSrc;
    }, [imageSrc, format, fitMode, backgroundColor, zoom, pan, customSize, t]);

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        setIsDragging(true);
        setLastPointer({ x: e.clientX, y: e.clientY });
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>): void => {
        if (!isDragging) return;
        const canvas = e.currentTarget;
        // The canvas is shown smaller than its pixel size, so scale the movement up
        const displayRatio = canvas.width / (canvas.getBoundingClientRect().width || canvas.width);
        const dx = e.clientX - lastPointer.x;
        const dy = e.clientY - lastPointer.y;
        setPan((prev: Point) => ({ x: prev.x + dx * displayRatio, y: prev.y + dy * displayRatio }));
        setLastPointer({ x: e.clientX, y: e.clientY });
    };

    const handlePointerUp = (): void => setIsDragging(false);

    const handleDownload = (): void => {
        if (!canvasRef.current) return;
        try {
            downloadHref(canvasRef.current.toDataURL('image/png'), `resized-${format}.png`);
        } catch (error) {
            console.error('Image resizer download failed:', error);
            setResizerError(t('tools.errors.download', "We couldn't save that image. Please try again."));
        }
    };

    // --- Color Extractor Logic ---
    useEffect(() => {
        if (!paletteImage) return undefined;
        const url = URL.createObjectURL(paletteImage);
        setPaletteImageSrc(url);
        setExtractedColors([]);
        setPaletteError('');
        return () => URL.revokeObjectURL(url);
    }, [paletteImage]);

    useEffect(() => {
        const canvas = paletteCanvasRef.current;
        if (!paletteImageSrc || !canvas) return;

        const img = new window.Image();
        img.onload = (): void => {
            // Draw small for speed
            const width = 200;
            const height = (img.height / img.width) * width;
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
            ctx.drawImage(img, 0, 0, width, height);

            const imageData = ctx.getImageData(0, 0, width, height).data;
            const colorCounts: Record<string, number> = {};
            const quantization = 50; // Group similar colors

            for (let i = 0; i < imageData.length; i += 4) {
                if (imageData[i + 3] < 128) continue; // Skip transparent
                const r = Math.floor(imageData[i] / quantization) * quantization;
                const g = Math.floor(imageData[i + 1] / quantization) * quantization;
                const b = Math.floor(imageData[i + 2] / quantization) * quantization;
                const key = `${r},${g},${b}`;
                colorCounts[key] = (colorCounts[key] || 0) + 1;
            }

            const topColors = Object.entries(colorCounts)
                .sort(([, a], [, b]) => b - a)
                .slice(0, 5)
                .map(([key]) => '#' + key.split(',').map(Number).map(toHex).join(''));

            setExtractedColors(topColors);
        };
        img.onerror = (): void => {
            console.error('Color extractor: could not load the selected image');
            setPaletteError(t('tools.errors.imageLoad', "We couldn't open that image. Try a PNG or JPEG file."));
        };
        img.src = paletteImageSrc;
    }, [paletteImageSrc, t]);

    const handleExportCSV = (): void => {
        if (extractedColors.length === 0) return;
        const csvContent = `data:text/csv;charset=utf-8,Color Hex\n${extractedColors.join('\n')}`;
        downloadHref(encodeURI(csvContent), 'palette_colors.csv');
    };

    // --- Image Compressor Logic ---
    useEffect(() => {
        if (!compressorFile) return undefined;
        const url = URL.createObjectURL(compressorFile);
        setCompressorImageSrc(url);
        return () => URL.revokeObjectURL(url);
    }, [compressorFile]);

    const handleCompressorFile = (file: File | null): void => {
        setCompressorFile(file);
        setCompressorResult(null);
        setCompressError('');
    };

    const handleCompress = async (): Promise<void> => {
        if (!compressorFile) return;
        setCompressing(true);
        setCompressError('');
        try {
            const result = await compressImage(compressorFile, targetSize * 1024);
            setCompressorResult(result);
        } catch (error) {
            console.error('Compression failed:', error);
            setCompressError(t('tools.compressor.error', "We couldn't compress that image. Try a different file or a larger target size."));
        } finally {
            setCompressing(false);
        }
    };

    // --- Page actions ---
    const handleSelectTool = (tool: FreeTool): void => {
        setActiveTool(tool);
        analyticsService.trackFeatureUsage('free_tools', 'tool_selected', { tool });
    };

    const handleCTAClick = (ctaLocation: string): void => {
        analyticsService.trackFunnelSignup('2_cta_clicked', {
            cta_location: ctaLocation,
            timestamp: new Date().toISOString(),
        });
        analyticsService.trackClarityTag('cta_clicked', ctaLocation);
    };

    const currentSeo = getSeoData(location.pathname, activeTool);
    const uploadLabel = t('tools.upload.button', 'Upload image');
    const isUnderTarget: boolean = Boolean(compressorFile && compressorFile.size <= targetSize * 1024);
    const resizerSize = getResizerSize(format, customSize);
    const splitLimit = Number(splitLength);

    const tools: ToolInfo[] = [
        { id: 'resizer', name: t('tools.resizer.name', 'Image resizer'), description: t('tools.resizer.short', 'Fit photos to 1:1, 4:5 or 9:16') },
        { id: 'thread-creator', name: t('tools.thread.name', 'Thread splitter'), description: t('tools.thread.short', 'Turn long text into a numbered thread') },
        { id: 'colors', name: t('tools.colors.name', 'Color palette'), description: t('tools.colors.short', 'Pull hex codes from any image') },
        { id: 'utm', name: t('tools.utm.name', 'UTM builder'), description: t('tools.utm.short', 'Make trackable campaign links') },
        { id: 'compressor', name: t('tools.compressor.name', 'Image compressor'), description: t('tools.compressor.short', 'Shrink files under platform limits') },
    ];

    const setUtmField = (field: keyof UtmState) => (e: React.ChangeEvent<HTMLInputElement>): void => setUtmParams((prev: UtmState) => ({ ...prev, [field]: e.target.value }));

    return (
        <div className="ft">
            <SEO
                title={currentSeo.title}
                description={currentSeo.description}
                keywords={currentSeo.keywords}
                url={currentSeo.url}
                image={OG_IMAGE}
            />

            <PublicHeader onSignupClick={() => handleCTAClick('tools_nav_signup')} />

            <main className="lp-wrap ft-main">
                <header className="ft-head">
                    <span className="sc-kicker">{t('tools.kicker', 'Free, no sign-up needed')}</span>
                    <h1 className="ft-h1">{t('tools.title', 'Free tools for social media creators')}</h1>
                    <p className="ft-lede">
                        {t('tools.subtitle', 'Essential free tools to help you create better content for Threads and Instagram.')}
                    </p>
                </header>

                <ul className="ft-switch" aria-label={t('tools.switcherLabel', 'Choose a tool')}>
                    {tools.map((tool) => {
                        const Icon = TOOL_ICONS[tool.id];
                        return (
                            <li key={tool.id}>
                                <button
                                    type="button"
                                    className="ft-pick"
                                    aria-pressed={activeTool === tool.id}
                                    aria-controls={`ft-tool-${tool.id}`}
                                    onClick={() => handleSelectTool(tool.id)}
                                >
                                    <span className="ft-pick-icon" aria-hidden="true"><Icon size={18} /></span>
                                    <span className="ft-pick-name">{tool.name}</span>
                                    <span className="ft-pick-desc">{tool.description}</span>
                                </button>
                            </li>
                        );
                    })}
                </ul>

                {/* All tools stay mounted (hidden when inactive) so uploads and canvases survive switching */}

                {/* --- IMAGE RESIZER --- */}
                <div id="ft-tool-resizer" className="ft-stack" hidden={activeTool !== 'resizer'}>
                    <section className="sc-card ft-tool" aria-labelledby="ft-title-resizer">
                        <div className="ft-tool-head">
                            <h2 id="ft-title-resizer" className="ft-h2">{t('tools.resizer.title', 'Social media image resizer')}</h2>
                            <p className="ft-muted">{t('tools.resizer.intro', 'Upload an image, choose a format, and drag to position it perfectly.')}</p>
                        </div>

                        <UploadArea
                            id="ft-resizer-file"
                            buttonLabel={uploadLabel}
                            hint={t('tools.upload.hintPngJpeg', 'PNG or JPEG')}
                            accept="image/png,image/jpeg"
                            fileName={imageFile?.name}
                            onFile={setImageFile}
                        />
                        {resizerError && <p className="ft-error" role="alert">{resizerError}</p>}

                        {imageSrc && (
                            <div className="ft-cols">
                                <div className="ft-stack">
                                    <ChoiceGroup
                                        legend={t('tools.resizer.format', 'Format')}
                                        value={format}
                                        onChange={setFormat}
                                        options={[
                                            { label: t('tools.resizer.square', 'Square (1:1)'), value: 'square' },
                                            { label: t('tools.resizer.portrait', 'Portrait (4:5)'), value: 'portrait' },
                                            { label: t('tools.resizer.story', 'Story (9:16)'), value: 'story' },
                                            { label: t('tools.resizer.custom', 'Custom'), value: 'custom' },
                                        ]}
                                    />

                                    {format === 'custom' && (
                                        <div className="ft-pair">
                                            <div className="ft-field">
                                                <label htmlFor="ft-width" className="sc-label">{t('tools.resizer.width', 'Width (px)')}</label>
                                                <input
                                                    id="ft-width"
                                                    className="ft-input"
                                                    type="number"
                                                    min={100}
                                                    max={4000}
                                                    value={customSize.width}
                                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCustomSize((prev: ImageSize) => ({ ...prev, width: Number(e.target.value) }))}
                                                />
                                            </div>
                                            <div className="ft-field">
                                                <label htmlFor="ft-height" className="sc-label">{t('tools.resizer.height', 'Height (px)')}</label>
                                                <input
                                                    id="ft-height"
                                                    className="ft-input"
                                                    type="number"
                                                    min={100}
                                                    max={4000}
                                                    value={customSize.height}
                                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCustomSize((prev: ImageSize) => ({ ...prev, height: Number(e.target.value) }))}
                                                />
                                            </div>
                                        </div>
                                    )}

                                    <ChoiceGroup
                                        legend={t('tools.resizer.fitMode', 'Fit mode')}
                                        value={fitMode}
                                        onChange={setFitMode}
                                        options={[
                                            { label: t('tools.resizer.fill', 'Fill (crop)'), value: 'cover' },
                                            { label: t('tools.resizer.fit', 'Fit (bars)'), value: 'contain' },
                                        ]}
                                    />

                                    <div className="ft-field">
                                        <label htmlFor="ft-zoom" className="sc-label">
                                            {t('tools.resizer.zoom', { defaultValue: 'Zoom: {{percent}}%', percent: Math.round(zoom * 100) })}
                                        </label>
                                        <input
                                            id="ft-zoom"
                                            className="ft-range"
                                            type="range"
                                            min={0.5}
                                            max={3}
                                            step={0.01}
                                            value={zoom}
                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setZoom(Number(e.target.value))}
                                        />
                                    </div>

                                    {fitMode === 'contain' && (
                                        <div className="ft-field">
                                            <label htmlFor="ft-bg" className="sc-label">{t('tools.resizer.background', 'Background color')}</label>
                                            <div className="ft-color">
                                                <input
                                                    className="ft-input"
                                                    type="color"
                                                    value={backgroundColor}
                                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setBackgroundColor(e.target.value)}
                                                    aria-label={t('tools.resizer.pickColor', 'Pick a background color')}
                                                />
                                                <input
                                                    id="ft-bg"
                                                    className="ft-input"
                                                    type="text"
                                                    value={backgroundColor}
                                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setBackgroundColor(e.target.value)}
                                                />
                                            </div>
                                        </div>
                                    )}

                                    <div>
                                        <button type="button" className="sc-btn sc-btn-primary" onClick={handleDownload}>
                                            <IconDownload size={16} aria-hidden="true" />
                                            {t('tools.resizer.download', 'Download image')}
                                        </button>
                                    </div>
                                </div>

                                <div className="ft-stack">
                                    <div className="ft-row ft-row-between">
                                        <span className="sc-label">{t('tools.resizer.preview', 'Preview (drag to move)')}</span>
                                        <span className="sc-count">{resizerSize.width} × {resizerSize.height} px</span>
                                    </div>
                                    <div className="ft-preview">
                                        <canvas
                                            ref={canvasRef}
                                            className={`ft-canvas${isDragging ? ' is-dragging' : ''}`}
                                            aria-label={t('tools.resizer.canvasLabel', 'Resized image preview')}
                                            onPointerDown={handlePointerDown}
                                            onPointerMove={handlePointerMove}
                                            onPointerUp={handlePointerUp}
                                            onPointerCancel={handlePointerUp}
                                            onPointerLeave={handlePointerUp}
                                        />
                                    </div>
                                </div>
                            </div>
                        )}
                    </section>

                    <Guide
                        title={t('tools.resizer.guide.title', 'How to resize images for social media')}
                        intro={t('tools.resizer.guide.intro', 'Creating the perfect image for Instagram or Threads can be tricky with different aspect ratios. Our free Image Resizer tool simplifies this process.')}
                        steps={[
                            [t('tools.resizer.guide.s1.label', 'Upload your image'), t('tools.resizer.guide.s1.text', 'Select any PNG or JPEG file.')],
                            [t('tools.resizer.guide.s2.label', 'Choose your format'), t('tools.resizer.guide.s2.text', 'We offer presets for Square (1:1), Portrait (4:5), and Story (9:16), the standard sizes for Instagram and Threads. You can also set custom dimensions.')],
                            [t('tools.resizer.guide.s3.label', 'Adjust and crop'), t('tools.resizer.guide.s3.text', "Use the zoom slider and drag your image to frame it perfectly. Choose 'Fill' to crop or 'Fit' to add background bars.")],
                            [t('tools.resizer.guide.s4.label', 'Download'), t('tools.resizer.guide.s4.text', 'Get your optimized image instantly, ready to post.')],
                        ]}
                        subTitle={t('tools.resizer.guide.whyTitle', 'Why use this tool?')}
                        subText={t('tools.resizer.guide.whyText', 'Properly sized images perform better on social algorithms. Avoid awkward cropping by the app and ensure your visual content looks professional.')}
                    />
                </div>

                {/* --- THREAD SPLITTER --- */}
                <div id="ft-tool-thread-creator" className="ft-stack" hidden={activeTool !== 'thread-creator'}>
                    <section className="sc-card ft-tool" aria-labelledby="ft-title-thread">
                        <div className="ft-tool-head">
                            <h2 id="ft-title-thread" className="ft-h2">{t('tools.thread.title', 'Thread splitter and preview')}</h2>
                            <p className="ft-muted">{t('tools.thread.intro', "Write your long content here. We'll split it into a thread and show you a preview.")}</p>
                        </div>

                        <div className="ft-cols">
                            <div className="ft-stack">
                                <ChoiceGroup
                                    legend={t('tools.thread.limit', 'Character limit per post')}
                                    value={splitLength}
                                    onChange={setSplitLength}
                                    options={[
                                        { label: t('tools.thread.threads', 'Threads (500)'), value: '500' },
                                        { label: t('tools.thread.twitter', 'X / Twitter (280)'), value: '280' },
                                        { label: t('tools.thread.classic', 'Classic (140)'), value: '140' },
                                    ]}
                                />
                                <div className="ft-field">
                                    <label htmlFor="ft-thread-text" className="sc-label">{t('tools.thread.content', 'Your text')}</label>
                                    <textarea
                                        id="ft-thread-text"
                                        className="ft-input"
                                        placeholder={t('tools.thread.placeholder', 'Start writing your thread...')}
                                        value={threadContent}
                                        onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setThreadContent(e.target.value)}
                                    />
                                    <span className="sc-count" aria-live="polite">
                                        {t('tools.thread.counts', {
                                            defaultValue: '{{chars}} characters · {{posts}} posts',
                                            chars: threadContent.length,
                                            posts: threadPosts.length,
                                        })}
                                    </span>
                                </div>
                            </div>

                            <div className="ft-stack">
                                <span className="sc-label">{t('tools.thread.preview', 'Preview')}</span>
                                <div className="ft-thread">
                                    {threadPosts.length === 0 ? (
                                        <p className="ft-placeholder">{t('tools.thread.empty', 'Start typing to see the preview.')}</p>
                                    ) : (
                                        threadPosts.map((post, index) => (
                                            <article key={index} className="ft-post">
                                                <span className="ft-avatar" aria-hidden="true" />
                                                <div className="ft-stack" style={{ gap: 8 }}>
                                                    <div className="ft-row ft-row-between">
                                                        <span className="ft-h3" style={{ fontSize: 14 }}>{t('tools.thread.username', 'yourname')}</span>
                                                        <span className={`sc-count${post.length > splitLimit ? ' sc-count-over' : ''}`}>
                                                            {post.length} / {splitLimit}
                                                        </span>
                                                    </div>
                                                    <p className="ft-post-text">{post}</p>
                                                    <div>
                                                        <CopyAction
                                                            small
                                                            value={post}
                                                            label={t('tools.thread.copy', { defaultValue: 'Copy post {{n}}', n: index + 1 })}
                                                            copiedLabel={t('tools.copied', 'Copied')}
                                                        />
                                                    </div>
                                                </div>
                                            </article>
                                        ))
                                    )}
                                </div>
                            </div>
                        </div>
                    </section>

                    <Guide
                        title={t('tools.thread.guide.title', 'How to create viral threads')}
                        intro={t('tools.thread.guide.intro', 'Long-form content is taking over, but formatting it for Threads or Twitter (X) is a hassle. This tool does the heavy lifting.')}
                        steps={[
                            [t('tools.thread.guide.s1.label', 'Write your content'), t('tools.thread.guide.s1.text', 'Paste your article, blog post, or thoughts into the editor.')],
                            [t('tools.thread.guide.s2.label', 'Auto-split'), t('tools.thread.guide.s2.text', 'We automatically break your text into individual posts based on character limits (500 for Threads, 280 for Twitter).')],
                            [t('tools.thread.guide.s3.label', 'Preview'), t('tools.thread.guide.s3.text', 'See exactly how your thread will look to your followers.')],
                            [t('tools.thread.guide.s4.label', 'Copy and post'), t('tools.thread.guide.s4.text', 'Copy each segment with one click and paste it into your app.')],
                        ]}
                        subTitle={t('tools.thread.guide.tipsTitle', 'Tips for better threads')}
                        subText={t('tools.thread.guide.tipsText', 'Start with a strong hook in the first post. Use line breaks to make text readable. Number your posts (we do this automatically!) so readers follow the sequence.')}
                    />
                </div>

                {/* --- COLOR EXTRACTOR --- */}
                <div id="ft-tool-colors" className="ft-stack" hidden={activeTool !== 'colors'}>
                    <section className="sc-card ft-tool" aria-labelledby="ft-title-colors">
                        <div className="ft-tool-head">
                            <h2 id="ft-title-colors" className="ft-h2">{t('tools.colors.title', 'Color palette extractor')}</h2>
                            <p className="ft-muted">{t('tools.colors.intro', 'Upload an image to extract its dominant color palette.')}</p>
                        </div>

                        <UploadArea
                            id="ft-colors-file"
                            buttonLabel={uploadLabel}
                            hint={t('tools.upload.hintPngJpeg', 'PNG or JPEG')}
                            accept="image/png,image/jpeg"
                            fileName={paletteImage?.name}
                            onFile={setPaletteImage}
                        />
                        {paletteError && <p className="ft-error" role="alert">{paletteError}</p>}
                        <canvas ref={paletteCanvasRef} hidden />

                        {paletteImageSrc && (
                            <div className="ft-cols">
                                <div className="ft-preview">
                                    <img src={paletteImageSrc} alt={t('tools.colors.imageAlt', 'Uploaded image')} />
                                </div>

                                <div className="ft-stack">
                                    <div className="ft-row ft-row-between">
                                        <h3 className="ft-h3">{t('tools.colors.palette', 'Extracted palette')}</h3>
                                        <button
                                            type="button"
                                            className="sc-btn sc-btn-sm"
                                            onClick={handleExportCSV}
                                            disabled={extractedColors.length === 0}
                                        >
                                            <IconFileSpreadsheet size={16} aria-hidden="true" />
                                            {t('tools.colors.export', 'Export CSV')}
                                        </button>
                                    </div>
                                    {extractedColors.length > 0 ? (
                                        <ul className="ft-swatches">
                                            {extractedColors.map((color) => (
                                                <li key={color} className="ft-swatch">
                                                    <span className="ft-swatch-chip" style={{ backgroundColor: color }} aria-hidden="true" />
                                                    <code>{color}</code>
                                                    <CopyAction
                                                        small
                                                        value={color}
                                                        label={t('tools.copy', 'Copy')}
                                                        copiedLabel={t('tools.copied', 'Copied')}
                                                    />
                                                </li>
                                            ))}
                                        </ul>
                                    ) : (
                                        !paletteError && <p className="ft-placeholder">{t('tools.colors.processing', 'Processing image...')}</p>
                                    )}
                                </div>
                            </div>
                        )}
                    </section>

                    <Guide
                        title={t('tools.colors.guide.title', 'Extract colors from images')}
                        intro={t('tools.colors.guide.intro', 'Consistency is key to building a personal brand. Our Color Palette Extractor helps you find the exact colors used in your favorite images.')}
                        steps={[
                            [t('tools.colors.guide.s1.label', 'Upload an image'), t('tools.colors.guide.s1.text', 'It could be a photo you love, a screenshot of a brand you admire, or your own logo.')],
                            [t('tools.colors.guide.s2.label', 'Instant analysis'), t('tools.colors.guide.s2.text', 'Our algorithm scans the image pixels to find the most dominant and visually significant colors.')],
                            [t('tools.colors.guide.s3.label', 'Get hex codes'), t('tools.colors.guide.s3.text', 'We generate a 5-color palette with precise hex codes (e.g., #FF5733) that you can copy and use in your designs.')],
                        ]}
                        subTitle={t('tools.colors.guide.useTitle', 'Use cases')}
                        subText={t('tools.colors.guide.useText', 'Create matching backgrounds for your stories. Design cohesive highlight covers. Ensure your text overlays match your photography.')}
                    />
                </div>

                {/* --- UTM BUILDER --- */}
                <div id="ft-tool-utm" className="ft-stack" hidden={activeTool !== 'utm'}>
                    <section className="sc-card ft-tool" aria-labelledby="ft-title-utm">
                        <div className="ft-tool-head">
                            <h2 id="ft-title-utm" className="ft-h2">{t('tools.utm.title', 'UTM link builder')}</h2>
                            <p className="ft-muted">{t('tools.utm.intro', 'Create trackable URLs for your marketing campaigns.')}</p>
                        </div>

                        <div className="ft-cols">
                            <div className="ft-stack">
                                {([
                                    { field: 'url', label: t('tools.utm.url', 'Website URL'), placeholder: 'https://example.com', required: true, type: 'url' },
                                    { field: 'source', label: t('tools.utm.source', 'Campaign source'), placeholder: 'google, newsletter, threads', required: true },
                                    { field: 'medium', label: t('tools.utm.medium', 'Campaign medium (optional)'), placeholder: 'cpc, banner, email' },
                                    { field: 'campaign', label: t('tools.utm.campaign', 'Campaign name (optional)'), placeholder: 'spring_sale' },
                                    { field: 'term', label: t('tools.utm.term', 'Campaign term (optional)'), placeholder: 'running+shoes' },
                                    { field: 'content', label: t('tools.utm.content', 'Campaign content (optional)'), placeholder: 'logolink' },
                                ] as UtmFieldDef[]).map(({ field, label, placeholder, required, type = 'text' }) => (
                                    <div key={field} className="ft-field">
                                        <label htmlFor={`ft-utm-${field}`} className="sc-label">{label}</label>
                                        <input
                                            id={`ft-utm-${field}`}
                                            className="ft-input"
                                            type={type}
                                            placeholder={placeholder}
                                            required={required}
                                            value={utmParams[field]}
                                            onChange={setUtmField(field)}
                                        />
                                    </div>
                                ))}
                            </div>

                            <div className="ft-stack">
                                <span className="sc-label" id="ft-utm-result-label">{t('tools.utm.generated', 'Generated URL')}</span>
                                <p className="ft-output" aria-labelledby="ft-utm-result-label" aria-live="polite">
                                    {generatedUtm || t('tools.utm.empty', 'Fill in the fields to generate a URL...')}
                                </p>
                                <div>
                                    <CopyAction
                                        primary
                                        value={generatedUtm}
                                        disabled={!generatedUtm}
                                        label={t('tools.utm.copy', 'Copy URL')}
                                        copiedLabel={t('tools.copied', 'Copied')}
                                    />
                                </div>
                            </div>
                        </div>
                    </section>

                    <Guide
                        title={t('tools.utm.guide.title', 'Track your marketing campaigns')}
                        intro={t('tools.utm.guide.intro', "If you aren't tracking your links, you don't know what's working. UTM parameters are the industry standard for tracking traffic sources.")}
                        steps={[
                            [t('tools.utm.guide.s1.label', 'Enter your URL'), t('tools.utm.guide.s1.text', 'The page you want to send traffic to.')],
                            [t('tools.utm.guide.s2.label', 'Set source and medium'), t('tools.utm.guide.s2.text', "Where is the traffic coming from (e.g., 'newsletter', 'threads') and how (e.g., 'email', 'social')?")],
                            [t('tools.utm.guide.s3.label', 'Generate link'), t('tools.utm.guide.s3.text', 'We build the long URL for you automatically.')],
                            [t('tools.utm.guide.s4.label', 'Use it'), t('tools.utm.guide.s4.text', 'Paste this link in your bio, emails, or ads. Google Analytics will now show you exactly where your visitors came from.')],
                        ]}
                        subTitle={t('tools.utm.guide.whyTitle', 'Why UTMs matter')}
                        subText={t('tools.utm.guide.whyText', 'Stop guessing which post or email drove the sale. Use data to double down on what works.')}
                    />
                </div>

                {/* --- IMAGE COMPRESSOR --- */}
                <div id="ft-tool-compressor" className="ft-stack" hidden={activeTool !== 'compressor'}>
                    <section className="sc-card ft-tool" aria-labelledby="ft-title-compressor">
                        <div className="ft-tool-head">
                            <h2 id="ft-title-compressor" className="ft-h2">{t('tools.compressor.title', 'Image compressor for social media')}</h2>
                            <p className="ft-muted">{t('tools.compressor.intro', "Reduce image file size to fit platform limits like Bluesky's 1MB requirement.")}</p>
                        </div>

                        <UploadArea
                            id="ft-compressor-file"
                            buttonLabel={uploadLabel}
                            hint={t('tools.upload.hintWithWebp', 'PNG, JPEG or WebP')}
                            accept="image/png,image/jpeg,image/webp"
                            fileName={compressorFile?.name}
                            onFile={handleCompressorFile}
                        />

                        {compressorFile && compressorImageSrc && (
                            <div className="ft-cols">
                                <div className="ft-stack">
                                    <h3 className="ft-h3">{t('tools.compressor.original', 'Original image')}</h3>
                                    <div className="ft-preview">
                                        <img src={compressorImageSrc} alt={t('tools.compressor.originalAlt', 'Original')} />
                                    </div>
                                    <div className="ft-row">
                                        <span className={`sc-badge ${isUnderTarget ? 'sc-badge-success' : 'sc-badge-danger'}`}>
                                            {formatKb(compressorFile.size)}
                                        </span>
                                    </div>

                                    <ChoiceGroup
                                        legend={t('tools.compressor.target', 'Target size')}
                                        value={String(targetSize)}
                                        onChange={(val: string) => setTargetSize(Number(val))}
                                        options={[
                                            { label: '500 KB', value: '500' },
                                            { label: t('tools.compressor.bluesky', '1 MB (Bluesky)'), value: '1024' },
                                            { label: '2 MB', value: '2048' },
                                            { label: '5 MB', value: '5120' },
                                        ]}
                                    />

                                    <div>
                                        <button
                                            type="button"
                                            className="sc-btn sc-btn-primary"
                                            onClick={handleCompress}
                                            disabled={compressing || isUnderTarget}
                                            aria-busy={compressing}
                                        >
                                            <IconFileZip size={16} aria-hidden="true" />
                                            {compressing
                                                ? t('tools.compressor.compressing', 'Compressing...')
                                                : isUnderTarget
                                                    ? t('tools.compressor.underLimit', 'Already under limit')
                                                    : t('tools.compressor.compress', 'Compress image')}
                                        </button>
                                    </div>
                                    {compressError && <p className="ft-error" role="alert">{compressError}</p>}
                                </div>

                                <div className="ft-stack">
                                    <h3 className="ft-h3">{t('tools.compressor.result', 'Compressed result')}</h3>
                                    {compressorResult ? (
                                        <>
                                            <div className="ft-preview">
                                                <img src={compressorResult.dataUrl} alt={t('tools.compressor.resultAlt', 'Compressed')} />
                                            </div>
                                            <div className="ft-row">
                                                <span className="sc-badge sc-badge-success">{formatKb(compressorResult.compressedSize)}</span>
                                                <span className="sc-badge sc-badge-accent">
                                                    {t('tools.compressor.smaller', {
                                                        defaultValue: '{{percent}}% smaller',
                                                        percent: Math.round((1 - compressorResult.compressedSize / compressorResult.originalSize) * 100),
                                                    })}
                                                </span>
                                            </div>
                                            <div>
                                                <button
                                                    type="button"
                                                    className="sc-btn sc-btn-primary"
                                                    onClick={() => downloadHref(compressorResult.dataUrl, `compressed_${compressorFile.name || 'image.jpg'}`)}
                                                >
                                                    <IconDownload size={16} aria-hidden="true" />
                                                    {t('tools.compressor.download', 'Download compressed image')}
                                                </button>
                                            </div>
                                        </>
                                    ) : (
                                        <div className="ft-preview">
                                            <p className="ft-placeholder">
                                                {t('tools.compressor.empty', 'Choose a target size and press "Compress image" to see the result.')}
                                            </p>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </section>

                    <Guide
                        ordered={false}
                        title={t('tools.compressor.guide.title', 'Why compress images?')}
                        intro={t('tools.compressor.guide.intro', 'Social media platforms have file size limits. Bluesky limits images to 1MB, and large images can slow down uploads or fail entirely.')}
                        steps={[
                            ['Bluesky', t('tools.compressor.guide.bluesky', '1MB per image limit')],
                            ['Threads', t('tools.compressor.guide.threads', 'Large images may upload slowly')],
                            ['Twitter/X', t('tools.compressor.guide.twitter', '5MB for photos, 15MB for GIFs')],
                            ['Instagram', t('tools.compressor.guide.instagram', 'Optimal under 8MB for best quality')],
                        ]}
                    />
                </div>

                {/* Closing call to action */}
                <section aria-labelledby="ft-cta-title" className="ft-cta">
                    <div className="ft-cta-block" aria-hidden="true" />
                    <div className="ft-cta-copy">
                        <h2 id="ft-cta-title" className="ft-cta-title">{t('tools.cta.title', 'Made something? Schedule it everywhere.')}</h2>
                        <p className="ft-cta-sub">
                            {t('tools.cta.subtitle', 'Sidecar drafts a week of posts in your voice and publishes them to Threads, Instagram, Bluesky and more. Free plan, no card needed.')}
                        </p>
                    </div>
                    <Link to="/signup" className="sc-btn sc-btn-primary sc-btn-lg" onClick={() => handleCTAClick('tools_bottom_cta')}>
                        {t('landing.hero.startFree', 'Start free')}
                    </Link>
                </section>
            </main>

            <PublicFooter />
        </div>
    );
};

export default FreeTools;
