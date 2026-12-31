import { expect, test } from 'vitest'
import { areaAround, areaBetween, moveArea, replacePicture, resizeArea, viewsOf, type Area } from '../../src/cockpit/regions.ts'
import type { Region } from '../../src/shared/cockpit-views.ts'

const picture = { width: 1000, height: 500 }
const pixels = (area: Area, { width, height } = picture) => [area.width * width, area.height * height]

test('a rectangle can be drawn in any direction', () => {
  const area = areaBetween('rectangle', { x: 0.5, y: 0.5 }, { x: 0.25, y: 0.75 }, picture)
  expect(area).toEqual({ shape: 'rectangle', x: 0.25, y: 0.5, width: 0.25, height: 0.25 })
})

test('a circle stays round and inside the picture', () => {
  const [width, height] = pixels(areaBetween('circle', { x: 0.5, y: 0.5 }, { x: 0.6, y: 0.55 }, picture))
  expect(width).toBeCloseTo(100)
  expect(height).toBeCloseTo(100)

  const limited = areaBetween('circle', { x: 0.1, y: 0.8 }, { x: 0.9, y: 1 }, picture)
  expect(limited.y + limited.height).toBeCloseTo(1)
  expect(pixels(limited)[0]).toBeCloseTo(pixels(limited)[1]!)
  const upwards = areaBetween('circle', { x: 0.05, y: 0.5 }, { x: 0, y: 0 }, picture)
  expect(upwards.x).toBeCloseTo(0)
  expect(upwards.y).toBeCloseTo(0.4)
})

test('moving and placing never leaves the picture', () => {
  const area: Area = { shape: 'rectangle', x: 0.7, y: 0.1, width: 0.2, height: 0.2 }
  const moved = moveArea(area, 0.5, -0.5)
  expect(moved.x).toBeCloseTo(0.8)
  expect(moved).toMatchObject({ y: 0, width: 0.2, height: 0.2 })
  expect(areaAround('ellipse', { x: 0, y: 1 }, { width: 0.2, height: 0.4 }, picture)).toMatchObject({ x: 0, y: 0.6 })
})

test('resizing keeps a circle round, also when it shrinks', () => {
  const circle = areaAround('circle', { x: 0.5, y: 0.5 }, { width: 0.1, height: 0.2 }, picture)
  for (const [dx, dy, size] of [[0.05, 0, 150], [-0.05, 0, 50], [0, -0.1, 50]] as const) {
    const [width, height] = pixels(resizeArea(circle, dx, dy, picture))
    expect(width).toBeCloseTo(size)
    expect(height).toBeCloseTo(size)
  }
  expect(resizeArea(circle, -1, 0, picture).width).toBeGreaterThan(0)
})

test('a replaced picture keeps every region, and circles stay round', () => {
  const rectangle: Region = { id: 'a', entry: 'x', shape: 'rectangle', x: 0.1, y: 0.1, width: 0.2, height: 0.2 }
  const circle: Region = { id: 'b', shape: 'circle', x: 0.5, y: 0.5, width: 0.1, height: 0.2 }
  const view = replacePicture({ id: 'v', name: 'Front', image: 'old', ...picture, regions: [rectangle, circle] }, { image: 'new', width: 800, height: 800 })
  expect(view).toMatchObject({ id: 'v', name: 'Front', image: 'new', width: 800 })
  expect(view.regions[0]).toEqual(rectangle)
  const [width, height] = pixels(view.regions[1]!, view)
  expect(width).toBeCloseTo(height!)
  expect(viewsOf('x', [view, { ...view, regions: [circle] }])).toEqual([view])
})
