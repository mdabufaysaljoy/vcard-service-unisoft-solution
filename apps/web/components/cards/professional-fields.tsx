'use client';
import {
  templates,
  galleryLayouts,
  socialPlatforms,
  socialRegistry,
  emptyProfessional,
  emptyDraft,
  type CardDraft,
  type Professional,
} from '@vcard/contracts';
import { AppearancePreview, pagePresets } from './preset-gallery';
import { contrastRatio } from '@vcard/card-renderer';
import {
  Text,
  Select,
  Check,
  NumberField,
  Order,
  ImageSlot,
  reorder,
} from './fields';
import {
  AccordionCard,
  ColorHexInput,
  GalleryLayoutIcon,
  SubSection,
  ToggleSwitch,
  socialBrandColors,
} from './studio-ui';
export { RichSummary } from './rich-summary';

const quickPalettes = [
  {
    name: 'vCard Plum',
    accent: '#883980',
    secondary: '#f7ecf6',
    background: '#ffffff',
    heading: '#1f1624',
    body: '#55465c',
    navigation: '#883980',
  },
  {
    name: 'Aqua Teal',
    accent: '#009e82',
    secondary: '#e0fbf5',
    background: '#ffffff',
    heading: '#0d3b33',
    body: '#365e57',
    navigation: '#009e82',
  },
  {
    name: 'Emerald Green',
    accent: '#15803d',
    secondary: '#dcfce7',
    background: '#ffffff',
    heading: '#14532d',
    body: '#3b6147',
    navigation: '#15803d',
  },
  {
    name: 'Gold Olive',
    accent: '#9a7b00',
    secondary: '#fef9c3',
    background: '#fffef5',
    heading: '#3f3406',
    body: '#635622',
    navigation: '#9a7b00',
  },
  {
    name: 'Coral Brick',
    accent: '#c23519',
    secondary: '#fee8e2',
    background: '#fffaf8',
    heading: '#3b150d',
    body: '#6c4036',
    navigation: '#c23519',
  },
  {
    name: 'Teal Coral',
    accent: '#3d5a5e',
    secondary: '#ffe4e6',
    background: '#ffffff',
    heading: '#1e3538',
    body: '#4b6366',
    navigation: '#e15554',
  },
  {
    name: 'Violet Magenta',
    accent: '#7c3aed',
    secondary: '#f5e8ff',
    background: '#ffffff',
    heading: '#2e1065',
    body: '#5b447a',
    navigation: '#c026d3',
  },
  {
    name: 'Royal Blue',
    accent: '#1d5bf6',
    secondary: '#eff4ff',
    background: '#ffffff',
    heading: '#111827',
    body: '#475569',
    navigation: '#1d5bf6',
  },
  {
    name: 'Deep Forest',
    accent: '#065f46',
    secondary: '#d1fae5',
    background: '#ffffff',
    heading: '#064e3b',
    body: '#335c50',
    navigation: '#065f46',
  },
  {
    name: 'Midnight Gold',
    accent: '#d5b675',
    secondary: '#30404a',
    background: '#18252d',
    heading: '#fff1cd',
    body: '#e0e6e8',
    navigation: '#d5b675',
  },
];

export function AppearanceSection({
  draft,
  onChange,
}: {
  draft: CardDraft;
  onChange: (update: (draft: CardDraft) => CardDraft) => void;
}) {
  const a = draft.appearance;
  const p = draft.professional;
  const palette = (colors: Partial<CardDraft['appearance']>) =>
    onChange((d) => ({ ...d, appearance: { ...d.appearance, ...colors } }));

  return (
    <AccordionCard
      icon="palette"
      title="Appearance"
      subtitle="Customize the style and template."
      badge={a.template[0]!.toUpperCase() + a.template.slice(1)}
      defaultOpen
      groupName="card-editor"
    >
      <SubSection title="Select Template" defaultOpen>
        <div
          className="template-strip"
          role="group"
          aria-label="Professional page presets"
        >
          {pagePresets.map((preset) => (
            <button
              type="button"
              className="preset-tile"
              key={preset.name}
              aria-pressed={
                JSON.stringify(a) === JSON.stringify(preset.appearance)
              }
              onClick={() => palette(preset.appearance)}
            >
              <AppearancePreview appearance={preset.appearance} />
              <strong>{preset.name}</strong>
              <span>{preset.description}</span>
            </button>
          ))}
        </div>
        <details className="layout-options">
          <summary>Choose layout structure only</summary>
          <div
            className="template-strip"
            role="group"
            aria-label="Card templates"
          >
            {templates.map((template) => (
              <button
                type="button"
                className="preset-tile"
                key={template}
                aria-pressed={a.template === template}
                onClick={() =>
                  palette({
                    ...a,
                    template,
                    ...(template === 'nocturne'
                      ? pagePresets.find(
                          (item) => item.appearance.template === 'nocturne',
                        )!.appearance
                      : {}),
                  })
                }
              >
                <AppearancePreview appearance={{ ...a, template }} />
                <strong>
                  {template[0]!.toUpperCase() + template.slice(1)}
                </strong>
              </button>
            ))}
          </div>
        </details>
      </SubSection>

      <SubSection title="Design" defaultOpen={false}>
        <div
          className="palette-pill-row"
          role="group"
          aria-label="Palette presets"
        >
          {quickPalettes.map(({ name, ...colors }) => (
            <button
              key={name}
              type="button"
              className="palette-pill-btn"
              title={name}
              aria-label={`${name} palette`}
              aria-pressed={
                a.accent.toLowerCase() === colors.accent.toLowerCase() &&
                a.background.toLowerCase() === colors.background.toLowerCase()
              }
              onClick={() => palette(colors)}
            >
              <span
                className="palette-pill-half"
                style={{ backgroundColor: colors.background }}
              />
              <span
                className="palette-pill-half"
                style={{ backgroundColor: colors.accent }}
              />
            </button>
          ))}
        </div>
        <div className="studio-soft-box">
          <div className="studio-color-row">
            <ColorHexInput
              label="Primary"
              value={a.accent}
              onChange={(accent) => palette({ accent, navigation: accent })}
            />
            <ColorHexInput
              label="Secondary"
              value={a.secondary}
              onChange={(secondary) => palette({ secondary })}
            />
            <ColorHexInput
              label="Background"
              value={a.background}
              onChange={(background) => palette({ background })}
            />
            <button
              type="button"
              className="studio-expand-btn"
              onClick={() =>
                palette({
                  background: a.body,
                  body: a.background,
                  heading: a.background,
                })
              }
            >
              ↺ Invert
            </button>
          </div>
          <div className="studio-color-row">
            <ColorHexInput
              label="Heading text"
              value={a.heading}
              onChange={(heading) => palette({ heading })}
            />
            <ColorHexInput
              label="Body text"
              value={a.body}
              onChange={(body) => palette({ body })}
            />
            <ColorHexInput
              label="Button / nav"
              value={a.navigation}
              onChange={(navigation) => palette({ navigation })}
            />
          </div>
        </div>
        {(contrastRatio(a.body, a.background) < 4.5 ||
          contrastRatio(a.heading, a.background) < 3 ||
          contrastRatio(a.heading, a.secondary) < 3 ||
          p.richSummary.some(
            (paragraph) =>
              paragraph.color &&
              contrastRatio(paragraph.color, a.background) < 4.5,
          )) && (
          <p role="status" className="notice notice-error">
            Low text contrast. Review text and background colors for
            readability.
          </p>
        )}
      </SubSection>

      <SubSection title="Fonts & Alignment" defaultOpen={false}>
        <div className="studio-soft-box">
          <Select
            label="Font family"
            value={a.font}
            options={['sans', 'serif', 'mono']}
            labels={{ sans: 'Sans-serif', serif: 'Serif', mono: 'Monospace' }}
            onChange={(font) => palette({ font })}
          />
          <Select
            label="Text align"
            value={a.align}
            options={['left', 'center']}
            labels={{ left: 'Left', center: 'Centered' }}
            onChange={(align) => palette({ align })}
          />
          <div className="field-grid">
            <NumberField
              label="Heading size (px)"
              value={a.headingSize}
              min={24}
              max={48}
              onChange={(headingSize) => {
                if (headingSize !== null) palette({ headingSize });
              }}
            />
            <NumberField
              label="Body size (px)"
              value={a.bodySize}
              min={12}
              max={22}
              onChange={(bodySize) => {
                if (bodySize !== null) palette({ bodySize });
              }}
            />
          </div>
        </div>
        <button
          type="button"
          className="studio-expand-btn"
          onClick={() => palette(emptyDraft().appearance)}
        >
          Reset design defaults
        </button>
      </SubSection>
    </AccordionCard>
  );
}

export function LocationSubSection({
  draft,
  onChange,
}: {
  draft: CardDraft;
  onChange: (update: (draft: CardDraft) => CardDraft) => void;
}) {
  const loc = draft.professional.location;
  const location = (patch: Partial<Professional['location']>) =>
    onChange((d) => ({
      ...d,
      professional: {
        ...d.professional,
        location: { ...d.professional.location, ...patch },
      },
    }));

  function normalizeMapInput(raw: string): string {
    const trimmed = raw.trim();
    const match = trimmed.match(/src=["'](https:\/\/[^"']+)["']/i);
    return match?.[1] ?? raw;
  }

  return (
    <SubSection title="Location" defaultOpen={false}>
      <div className="studio-tabs" role="group" aria-label="Location mode">
        {(
          [
            ['full', 'Complete'],
            ['map', 'Map URL / Embed'],
            ['coordinates', 'Coordinates'],
            ['none', 'None'],
          ] as const
        ).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            aria-pressed={loc.mode === mode}
            onClick={() =>
              location({
                mode,
                ...(mode !== 'none' && loc.mode === 'none'
                  ? { showMap: true }
                  : {}),
              })
            }
          >
            {label}
          </button>
        ))}
      </div>
      {loc.mode !== 'none' && (
        <div className="studio-soft-box">
          <Select
            label="Location map preview"
            value={loc.showMap ? 'show' : 'hide'}
            options={['show', 'hide']}
            labels={{
              show: 'Show Google Maps iframe preview',
              hide: 'Address text only (no map)',
            }}
            onChange={(choice) => location({ showMap: choice === 'show' })}
          />
          <div className="field-grid">
            <Text
              label="Section heading"
              value={loc.label}
              max={120}
              help="Main title next to the location icon (e.g. Office Location)."
              onChange={(label) => location({ label })}
            />
            <Text
              label="Address / subtitle above map"
              value={loc.addressLine ?? ''}
              max={240}
              help="Separate line shown directly above the map (e.g. House 12, Dhaka)."
              onChange={(addressLine) => location({ addressLine })}
            />
          </div>
          {loc.mode === 'full' && (
            <>
              <ToggleSwitch
                label="Street number first"
                checked={loc.streetNumberFirst}
                onChange={(streetNumberFirst) =>
                  location({ streetNumberFirst })
                }
              />
              <div className="field-grid">
                {(
                  [
                    ['street', 'Street', 160],
                    ['houseNumber', 'Number', 40],
                    ['postalCode', 'Postal Code', 40],
                    ['city', 'City', 100],
                    ['state', 'State / Province', 100],
                    ['country', 'Country', 100],
                  ] as const
                ).map(([key, label, max]) => (
                  <Text
                    key={key}
                    label={label}
                    max={max}
                    value={loc[key]}
                    onChange={(value) => location({ [key]: value })}
                  />
                ))}
              </div>
            </>
          )}
          {loc.mode === 'map' && (
            <Text
              label="Google Maps URL or Embed iframe"
              path="professional.location.mapUrl"
              value={loc.mapUrl}
              help="Paste a Google Maps link or Share → Embed a map <iframe> code (the HTTPS embed URL is extracted automatically)."
              onChange={(raw) =>
                location({
                  mapUrl: normalizeMapInput(raw),
                  showMap: true,
                })
              }
            />
          )}
          {loc.mode === 'coordinates' && (
            <div className="field-grid">
              <NumberField
                label="Latitude"
                value={loc.latitude}
                min={-90}
                max={90}
                step={0.000001}
                onChange={(latitude) => location({ latitude })}
              />
              <NumberField
                label="Longitude"
                value={loc.longitude}
                min={-180}
                max={180}
                step={0.000001}
                onChange={(longitude) => location({ longitude })}
              />
            </div>
          )}
          <div className="field-grid">
            <Text
              label="Get directions link URL (optional)"
              path="professional.location.directionsUrl"
              value={loc.directionsUrl ?? ''}
              help="Optional separate HTTPS URL for the directions link (defaults to the map/address above)."
              onChange={(directionsUrl) => location({ directionsUrl })}
            />
            <Text
              label="Directions link text (optional)"
              value={loc.directionsLabel ?? ''}
              max={80}
              help="Defaults to 'Get directions'."
              onChange={(directionsLabel) => location({ directionsLabel })}
            />
          </div>
          <div>
            <button
              type="button"
              className="studio-expand-btn"
              onClick={() =>
                onChange((d) => ({
                  ...d,
                  professional: {
                    ...d.professional,
                    location: emptyProfessional().location,
                  },
                }))
              }
            >
              Delete address
            </button>
          </div>
        </div>
      )}
    </SubSection>
  );
}

export function ProfessionalFields({
  draft,
  onChange,
}: {
  draft: CardDraft;
  onChange: (update: (draft: CardDraft) => CardDraft) => void;
}) {
  const p = draft.professional;
  const isOrg = Boolean(
    draft.profile.entityType && draft.profile.entityType !== 'individual',
  );
  const change = (update: (p: Professional) => Professional) =>
    onChange((d) => ({ ...d, professional: update(d.professional) }));
  const company = (
    id: string,
    update: (
      c: Professional['companies'][number],
    ) => Professional['companies'][number],
  ) =>
    change((prev) => ({
      ...prev,
      companies: prev.companies.map((c) => (c.id === id ? update(c) : c)),
    }));
  const social = (
    id: string,
    patch: Partial<Professional['social']['links'][number]>,
  ) =>
    change((prev) => ({
      ...prev,
      social: {
        ...prev.social,
        links: prev.social.links.map((l) =>
          l.id === id ? { ...l, ...patch } : l,
        ),
      },
    }));
  const action = (
    id: string,
    patch: Partial<Professional['actions'][number]>,
  ) =>
    change((prev) => ({
      ...prev,
      actions: prev.actions.map((l) => (l.id === id ? { ...l, ...patch } : l)),
    }));

  const detailCount =
    p.media.gallery.length +
    p.companies.length +
    p.social.links.length +
    p.actions.length;

  return (
    <AccordionCard
      icon="content"
      title="Content"
      subtitle="All the details about your card."
      badge={detailCount ? `${detailCount} items` : undefined}
      groupName="card-editor"
    >
      <SubSection title="Images" defaultOpen={false}>
        {p.media.gallery.length < 20 && (
          <ImageSlot
            label="Upload Images"
            purpose="gallery"
            assetId={null}
            onChange={(assetId) => {
              if (assetId)
                change((prev) => ({
                  ...prev,
                  media: {
                    ...prev.media,
                    gallery: [
                      ...prev.media.gallery,
                      {
                        id: crypto.randomUUID(),
                        assetId,
                        alt: '',
                        caption: '',
                      },
                    ],
                  },
                }));
            }}
          />
        )}
        <div className="field">
          <span>View Type</span>
          <div
            className="gallery-layout-strip"
            role="group"
            aria-label="Gallery layout"
          >
            {galleryLayouts.map((layout) => (
              <button
                key={layout}
                type="button"
                className="gallery-layout-tile"
                aria-pressed={p.media.layout === layout}
                onClick={() =>
                  change((prev) => ({
                    ...prev,
                    media: { ...prev.media, layout },
                  }))
                }
              >
                <GalleryLayoutIcon layout={layout} />
                <span>{layout[0]!.toUpperCase() + layout.slice(1)}</span>
              </button>
            ))}
          </div>
        </div>
        {p.media.gallery.map((g, i) => (
          <div className="studio-soft-box" key={g.id}>
            <ImageSlot
              label={`Gallery image ${i + 1}`}
              purpose="gallery"
              assetId={g.assetId}
              onChange={(assetId) =>
                change((prev) => ({
                  ...prev,
                  media: {
                    ...prev.media,
                    gallery: assetId
                      ? prev.media.gallery.map((item) =>
                          item.id === g.id ? { ...item, assetId } : item,
                        )
                      : prev.media.gallery.filter((item) => item.id !== g.id),
                  },
                }))
              }
            />
            <div className="field-grid">
              <Text
                label={`Image ${i + 1} alt text`}
                value={g.alt}
                max={240}
                onChange={(alt) =>
                  change((prev) => ({
                    ...prev,
                    media: {
                      ...prev.media,
                      gallery: prev.media.gallery.map((item) =>
                        item.id === g.id ? { ...item, alt } : item,
                      ),
                    },
                  }))
                }
              />
              <Text
                label={`Image ${i + 1} caption`}
                value={g.caption}
                max={500}
                onChange={(caption) =>
                  change((prev) => ({
                    ...prev,
                    media: {
                      ...prev.media,
                      gallery: prev.media.gallery.map((item) =>
                        item.id === g.id ? { ...item, caption } : item,
                      ),
                    },
                  }))
                }
              />
            </div>
            <Order
              name={`gallery image ${i + 1}`}
              index={i}
              count={p.media.gallery.length}
              onMove={(d) =>
                change((prev) => ({
                  ...prev,
                  media: {
                    ...prev.media,
                    gallery: reorder(prev.media.gallery, i, d),
                  },
                }))
              }
              onRemove={() =>
                change((prev) => ({
                  ...prev,
                  media: {
                    ...prev.media,
                    gallery: prev.media.gallery.filter(
                      (item) => item.id !== g.id,
                    ),
                  },
                }))
              }
            />
          </div>
        ))}
      </SubSection>

      <SubSection
        title={isOrg ? 'Divisions, branches & services' : 'Companies'}
        defaultOpen={false}
      >
        {p.companies.map((c, i) => (
          <div className="studio-soft-box" key={c.id}>
            <strong>
              {isOrg ? `Division / Service ${i + 1}` : `Company ${i + 1}`}
            </strong>
            <div className="field-grid">
              <Text
                label={`Company ${i + 1} name`}
                path={`professional.companies.${i}.name`}
                value={c.name}
                max={160}
                onChange={(name) => company(c.id, (v) => ({ ...v, name }))}
              />
              <Text
                label={`Company ${i + 1} website`}
                path={`professional.companies.${i}.website`}
                value={c.website}
                onChange={(website) =>
                  company(c.id, (v) => ({ ...v, website }))
                }
              />
            </div>
            <Text
              label={`Company ${i + 1} description`}
              value={c.description}
              max={1000}
              multiline
              onChange={(description) =>
                company(c.id, (v) => ({ ...v, description }))
              }
            />
            {c.roles.map((r, n) => (
              <div key={r.id} className="contact-row-bar">
                <Text
                  label={`Role / profession ${n + 1}`}
                  value={r.title}
                  max={120}
                  onChange={(title) =>
                    company(c.id, (v) => ({
                      ...v,
                      roles: v.roles.map((role) =>
                        role.id === r.id ? { ...role, title } : role,
                      ),
                    }))
                  }
                />
                <div className="contact-row-footer">
                  <Check
                    label={`Primary role`}
                    value={c.primaryRoleId === r.id}
                    onChange={(val) =>
                      company(c.id, (v) => ({
                        ...v,
                        primaryRoleId: val ? r.id : null,
                      }))
                    }
                  />
                  <button
                    type="button"
                    className="studio-expand-btn"
                    onClick={() =>
                      company(c.id, (v) => ({
                        ...v,
                        roles: v.roles.filter((role) => role.id !== r.id),
                        primaryRoleId:
                          v.primaryRoleId === r.id ? null : v.primaryRoleId,
                      }))
                    }
                  >
                    Remove role
                  </button>
                </div>
              </div>
            ))}
            <div className="contact-row-footer">
              <button
                type="button"
                className="pill-btn-outline"
                disabled={c.roles.length >= 5}
                onClick={() =>
                  company(c.id, (v) => ({
                    ...v,
                    roles: [...v.roles, { id: crypto.randomUUID(), title: '' }],
                  }))
                }
              >
                + Add profession / role
              </button>
              <Check
                label="Primary"
                value={c.primary}
                onChange={(v) =>
                  change((prev) => ({
                    ...prev,
                    companies: prev.companies.map((item) => ({
                      ...item,
                      primary: item.id === c.id ? v : false,
                    })),
                  }))
                }
              />
              <Check
                label="Visible"
                value={c.visible}
                onChange={(visible) =>
                  company(c.id, (v) => ({ ...v, visible }))
                }
              />
            </div>
            <Order
              name={`company ${i + 1}`}
              index={i}
              count={p.companies.length}
              onMove={(d) =>
                change((prev) => ({
                  ...prev,
                  companies: reorder(prev.companies, i, d),
                }))
              }
              onRemove={() =>
                change((prev) => ({
                  ...prev,
                  companies: prev.companies.filter((item) => item.id !== c.id),
                }))
              }
            />
          </div>
        ))}
        <div>
          <button
            type="button"
            className="pill-btn-outline"
            disabled={p.companies.length >= 10}
            onClick={() =>
              change((prev) => ({
                ...prev,
                companies: [
                  ...prev.companies,
                  {
                    id: crypto.randomUUID(),
                    name: '',
                    website: '',
                    description: '',
                    roles: [],
                    primaryRoleId: null,
                    primary: false,
                    visible: true,
                  },
                ],
              }))
            }
          >
            + Add {isOrg ? 'division / service' : 'company'}
          </button>
        </div>
      </SubSection>

      <SubSection title="Customize your buttons" defaultOpen={false}>
        <div className="studio-soft-box">
          <Text
            label="Save contact button label"
            value={p.download.label}
            max={80}
            onChange={(label) =>
              change((prev) => ({
                ...prev,
                download: { ...prev.download, label },
              }))
            }
          />
          <ToggleSwitch
            label={`"${p.download.label || 'Save contact'}" at the top`}
            checked={p.download.top}
            onChange={(top) =>
              change((prev) => ({
                ...prev,
                download: { ...prev.download, top },
              }))
            }
          />
          <ToggleSwitch
            label="Footer button"
            checked={p.download.footer}
            onChange={(footer) =>
              change((prev) => ({
                ...prev,
                download: { ...prev.download, footer },
              }))
            }
          />
          <ToggleSwitch
            label="Floating button"
            checked={p.download.floating}
            onChange={(floating) =>
              change((prev) => ({
                ...prev,
                download: { ...prev.download, floating },
              }))
            }
          />
        </div>
        {p.actions.map((l, i) => (
          <div className="studio-soft-box" key={l.id}>
            <Select
              label={`Shortcut ${i + 1} type`}
              value={l.kind}
              options={['phone', 'email', 'website', 'directions', 'custom']}
              onChange={(kind) => action(l.id, { kind, contactId: null })}
            />
            <Text
              label={`Shortcut ${i + 1} label`}
              path={`professional.actions.${i}.label`}
              value={l.label}
              max={80}
              onChange={(label) => action(l.id, { label })}
            />
            {l.kind === 'custom' ? (
              <Text
                label={`Shortcut ${i + 1} HTTPS URL`}
                path={`professional.actions.${i}.url`}
                value={l.url}
                onChange={(url) => action(l.id, { url })}
              />
            ) : l.kind !== 'directions' ? (
              <div className="field">
                <span>Link to contact</span>
                <div
                  className="visual-options"
                  role="group"
                  aria-label={`Action ${i + 1} contact`}
                >
                  {draft.contacts
                    .filter((c) => c.kind === l.kind && c.visible)
                    .map((c) => (
                      <button
                        type="button"
                        key={c.id}
                        aria-pressed={l.contactId === c.id}
                        onClick={() => action(l.id, { contactId: c.id })}
                      >
                        {c.label || c.value || c.kind}
                      </button>
                    ))}
                  {!draft.contacts.some(
                    (c) => c.kind === l.kind && c.visible,
                  ) && (
                    <span className="field-help">
                      Add a visible {l.kind} in Contact info first.
                    </span>
                  )}
                </div>
              </div>
            ) : null}
            <div className="contact-row-footer">
              <Check
                label={`Show shortcut ${i + 1}`}
                value={l.visible}
                onChange={(visible) => action(l.id, { visible })}
              />
              <Order
                name={`action ${i + 1}`}
                index={i}
                count={p.actions.length}
                onMove={(d) =>
                  change((prev) => ({
                    ...prev,
                    actions: reorder(prev.actions, i, d),
                  }))
                }
                onRemove={() =>
                  change((prev) => ({
                    ...prev,
                    actions: prev.actions.filter((item) => item.id !== l.id),
                  }))
                }
              />
            </div>
          </div>
        ))}
        <div>
          <button
            type="button"
            className="pill-btn-outline"
            disabled={p.actions.length >= 20}
            onClick={() =>
              change((prev) => ({
                ...prev,
                actions: [
                  ...prev.actions,
                  {
                    id: crypto.randomUUID(),
                    kind: 'custom',
                    contactId: null,
                    label: '',
                    url: '',
                    visible: true,
                  },
                ],
              }))
            }
          >
            + Add shortcut button
          </button>
        </div>
      </SubSection>

      <SubSection title="Contact Storage Options (.vcf)" defaultOpen={false}>
        <div className="studio-soft-box">
          <Select
            label="Contact Information"
            value={p.download.include}
            options={['title', 'organization', 'both']}
            labels={{
              title: 'Title only',
              organization: 'Organization only',
              both: 'Organization and title',
            }}
            onChange={(include) =>
              change((prev) => ({
                ...prev,
                download: { ...prev.download, include },
              }))
            }
          />
          <ToggleSwitch
            label="Include profile photo / brand logo in downloaded .vcf"
            checked={p.download.includePhoto}
            onChange={(includePhoto) =>
              change((prev) => ({
                ...prev,
                download: { ...prev.download, includePhoto },
              }))
            }
          />
        </div>
      </SubSection>

      <SubSection title="Social Networks" defaultOpen={false}>
        <Text
          label="Title"
          value={p.social.heading}
          max={80}
          onChange={(heading) =>
            change((prev) => ({ ...prev, social: { ...prev.social, heading } }))
          }
        />
        <ToggleSwitch
          label="Enable text labels"
          checked={p.social.showLabels}
          onChange={(showLabels) =>
            change((prev) => ({
              ...prev,
              social: { ...prev.social, showLabels },
            }))
          }
        />
        {p.social.links.map((l, i) => {
          const brand = socialBrandColors[l.platform] ?? {
            bg: '#334155',
            fg: '#ffffff',
            abbr: l.platform.slice(0, 2),
          };
          return (
            <div className="studio-soft-box" key={l.id}>
              <div className="contact-row-footer">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.55rem',
                  }}
                >
                  <span
                    className="social-badge-circle"
                    style={{ backgroundColor: brand.bg, color: brand.fg }}
                    aria-hidden="true"
                  >
                    {brand.abbr}
                  </span>
                  <strong>{l.platform}</strong>
                </div>
                <Order
                  name={`social ${i + 1}`}
                  index={i}
                  count={p.social.links.length}
                  onMove={(d) =>
                    change((prev) => ({
                      ...prev,
                      social: {
                        ...prev.social,
                        links: reorder(prev.social.links, i, d),
                      },
                    }))
                  }
                  onRemove={() =>
                    change((prev) => ({
                      ...prev,
                      social: {
                        ...prev.social,
                        links: prev.social.links.filter(
                          (item) => item.id !== l.id,
                        ),
                      },
                    }))
                  }
                />
              </div>
              <div className="field-grid">
                <Text
                  label="URL / @"
                  path={`professional.social.links.${i}.value`}
                  value={l.value}
                  onChange={(value) => social(l.id, { value })}
                  help={
                    socialRegistry[l.platform]
                      ? 'HTTPS URL or @handle'
                      : 'Complete HTTPS URL'
                  }
                />
                <Text
                  label="Text"
                  value={l.label}
                  max={80}
                  onChange={(label) => social(l.id, { label })}
                />
              </div>
              <Check
                label={`Show ${l.platform}`}
                value={l.visible}
                onChange={(visible) => social(l.id, { visible })}
              />
            </div>
          );
        })}
        <div className="field">
          <span>Add</span>
          <div
            className="social-add-grid"
            role="group"
            aria-label="Add social network"
          >
            {socialPlatforms.map((platform) => {
              const brand = socialBrandColors[platform] ?? {
                bg: '#475569',
                fg: '#ffffff',
                abbr: platform.slice(0, 2),
              };
              return (
                <button
                  key={platform}
                  type="button"
                  className="social-add-tile"
                  title={`Add ${platform}`}
                  aria-label={`Add ${platform}`}
                  disabled={p.social.links.length >= 50}
                  onClick={() =>
                    change((prev) => ({
                      ...prev,
                      social: {
                        ...prev.social,
                        links: [
                          ...prev.social.links,
                          {
                            id: crypto.randomUUID(),
                            platform,
                            value: '',
                            label: '',
                            visible: true,
                          },
                        ],
                      },
                    }))
                  }
                >
                  <span
                    className="social-badge-circle"
                    style={{ backgroundColor: brand.bg, color: brand.fg }}
                    aria-hidden="true"
                  >
                    {brand.abbr}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </SubSection>

      <SubSection title="Welcome screen" defaultOpen={false}>
        <ToggleSwitch
          label="Enable welcome screen"
          checked={p.welcome.enabled}
          onChange={(enabled) =>
            change((prev) => ({
              ...prev,
              welcome: { ...prev.welcome, enabled },
            }))
          }
        />
        <ImageSlot
          label="Upload welcome image"
          purpose="welcome"
          assetId={p.welcome.assetId}
          onChange={(assetId) =>
            change((prev) => ({
              ...prev,
              welcome: { ...prev.welcome, assetId },
            }))
          }
        />
        <Text
          label="Image description"
          value={p.welcome.alt}
          max={240}
          onChange={(alt) =>
            change((prev) => ({ ...prev, welcome: { ...prev.welcome, alt } }))
          }
        />
        <div className="field">
          <label htmlFor="welcome-seconds">
            Time: <strong>{p.welcome.seconds} seconds</strong>
          </label>
          <input
            id="welcome-seconds"
            type="range"
            min={2.5}
            max={10}
            step={0.5}
            value={p.welcome.seconds}
            onChange={(e) =>
              change((prev) => ({
                ...prev,
                welcome: { ...prev.welcome, seconds: Number(e.target.value) },
              }))
            }
          />
        </div>
        <Select
          label="Show once per"
          value={p.welcome.policy}
          options={['visit', 'session']}
          onChange={(policy) =>
            change((prev) => ({
              ...prev,
              welcome: { ...prev.welcome, policy },
            }))
          }
        />
      </SubSection>
    </AccordionCard>
  );
}
