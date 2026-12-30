/** Generates files in the formats DCS writes. All names, devices and bindings are invented. */
export type SampleRow = { id: string; name: string; category?: string; combos?: string }

export const stick = 'Example Stick {11111111-2222-3333-4444-555555555555}'
export const throttle = 'Example Throttle {66666666-7777-8888-9999-000000000000}'

export const ids = {
  flaps: 'd9001pnilunilcdnilvdnilvpnilvunil',
  lights: 'd9002pnilu9003cdnilvdnilvpnilvunil',
  radio: 'd9004pnilunilcd12vd-1vpnilvunil',
  beacon: 'd9005pnilunilcdnilvdnilvpnilvunil',
  pitch: 'a9001cdnil',
  zoom: 'a9002cdnil',
}

const catalogue: SampleRow[] = [
  { id: ids.flaps, name: 'Flaps Toggle', category: 'Example Systems' },
  { id: ids.lights, name: 'Lights & Signals ', category: 'Example Systems' },
  { id: ids.radio, name: 'Radio Select', category: 'Example Radio; Example Radio 1' },
  { id: ids.beacon, name: 'Beacon', category: 'Example Radio' },
  { id: ids.pitch, name: 'Example Pitch' },
  { id: ids.zoom, name: 'Example Zoom' },
]

export function report(device: string, combos: Record<string, string>, rows = catalogue): string {
  const body = rows.map(({ id, name, category = '' }) =>
    `        <tr>\n          <td>${combos[id] ?? ''}</td>\n          <td>${name}</td>\n          <td>${category}</td>\n          <td>${id}</td>\n        </tr>\n`)
  return `<head>
  <link href="C:\\Example\\layout.css" rel="stylesheet">
</head>
<section>
  <h1>${device}</h1>
    <table >
        <tr>
          <th>Combos</th>
          <th>Command</th>
          <th>Category</th>
          <th>Hash</th>
        </tr>
${body.join('')}    </table>
</section>
`
}

export const keyboardReport = () => report('Keyboard', {
  [ids.flaps]: 'LCtrl - 7', [ids.lights]: 'LShift - 1; V', [ids.radio]: 'RShift - -', [ids.beacon]: 'LAlt - ;; B',
})
export const stickReport = () => report(stick, { [ids.flaps]: 'JOY_BTN1; JOY_BTN2', [ids.beacon]: 'JOY_BTN4', [ids.pitch]: 'JOY_Y' })
export const throttleReport = () => report(throttle, { [ids.lights]: 'JOY_BTN1', [ids.zoom]: 'JOY_SLIDER1' })

/** Changes the pitch tuning, adds two buttons and removes a default. The beacon button is inherited. */
export const stickProfile = `local diff = {
	["axisDiffs"] = {
		["${ids.pitch}"] = {
			["changed"] = {
				[1] = {
					["filter"] = {
						["curvature"] = {
							[1] = 0.25,
						},
						["deadzone"] = 0,
						["exampleFutureField"] = 3,
						["invert"] = false,
						["saturationX"] = 1,
						["saturationY"] = 1,
						["slider"] = false,
					},
					["key"] = "JOY_Y",
				},
			},
			["name"] = "Example Pitch",
		},
	},
	["keyDiffs"] = {
		["${ids.flaps}"] = {
			["added"] = {
				[1] = {
					["key"] = "JOY_BTN1",
				},
				[2] = {
					["key"] = "JOY_BTN2",
				},
			},
			["name"] = "Flaps Toggle",
			["removed"] = {
				[1] = {
					["key"] = "JOY_BTN3",
				},
			},
		},
	},
}
return diff`

export const throttleProfile = `local diff = {
	["axisDiffs"] = {
		["${ids.zoom}"] = {
			["added"] = {
				[1] = {
					["key"] = "JOY_SLIDER1",
				},
			},
			["name"] = "Example Zoom",
		},
	},
}
return diff`

export const upload = (files: Record<string, string>) =>
  Object.entries(files).map(([name, content]) => ({ name, content: Buffer.from(content).toString('base64') }))
