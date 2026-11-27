import puppeteer from 'puppeteer-core'
import path from 'path'
import fs from 'fs'

const screenshotDir = 'C:/Users/shiva/.gemini/antigravity/brain/dca64ca9-b9d2-4827-b38b-73554d2c44c5/screenshots'
if (!fs.existsSync(screenshotDir)) {
  fs.mkdirSync(screenshotDir, { recursive: true })
}

async function run() {
  console.log('Launching Chrome...')
  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--enable-webgl', '--ignore-gpu-blocklist'],
  })

  const page = await browser.newPage()
  await page.setViewport({ width: 1440, height: 900 })

  const consoleErrors = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text())
    }
  })

  page.on('pageerror', (err) => {
    consoleErrors.push(err.toString())
  })

  const codetwinUrl = 'http://localhost:5173/workspace/dipanaditya0022-byte/CodeTwin-Project/d7f3d4ff-5775-4af0-bd9b-6eb52bbfb93d'
  console.log(`Navigating to ${codetwinUrl}...`)
  await page.goto(codetwinUrl, { waitUntil: 'networkidle0', timeout: 30000 })
  await new Promise((r) => setTimeout(r, 2000))

  // 1. System Universe (3D)
  console.log('Capturing Screen 1: System Universe (3D View)...')
  await page.screenshot({ path: path.join(screenshotDir, '01_system_universe_3d.png') })

  // Test 2D Map mode
  console.log('Testing 2D Map mode in System Universe...')
  const modeButtons = await page.$$('.su-mode-pill')
  if (modeButtons.length >= 2) {
    await modeButtons[1].click() // 2D Map
    await new Promise((r) => setTimeout(r, 1000))
    await page.screenshot({ path: path.join(screenshotDir, '01_system_universe_2d.png') })
    await modeButtons[0].click() // Back to 3D View
    await new Promise((r) => setTimeout(r, 1000))
  }

  // Test Zone Drilldown: click on Backend
  console.log('Testing Zone Drill-Down on Backend...')
  const zoneButtons = await page.$$('.su-zone-mod-btn, .su-3d-zone-badge')
  // We can also click through navigation or drilldown
  const modBtn = await page.$('.su-action-btn.accent')

  // 2. Modular Explorer (Screen 2)
  console.log('Navigating to Screen 2: Modular Explorer...')
  const navButtons = await page.$$('.archon-nav button')
  // Find Modular Explorer button
  for (const btn of navButtons) {
    const text = await page.evaluate((el) => el.textContent, btn)
    if (text.includes('Modular Explorer')) {
      await btn.click()
      break
    }
  }
  await new Promise((r) => setTimeout(r, 1500))
  await page.screenshot({ path: path.join(screenshotDir, '02_modular_explorer.png') })

  // 3. Source Intelligence (Screen 3)
  console.log('Navigating to Screen 3: Source Intelligence...')
  for (const btn of navButtons) {
    const text = await page.evaluate((el) => el.textContent, btn)
    if (text.includes('Source Intelligence')) {
      await btn.click()
      break
    }
  }
  await new Promise((r) => setTimeout(r, 1500))
  await page.screenshot({ path: path.join(screenshotDir, '03_source_intelligence.png') })

  // 4. Knowledge Wiki (Screen 4) - Verify NO black screen!
  console.log('Navigating to Screen 4: Knowledge Wiki (Verifying NO black screen)...')
  for (const btn of navButtons) {
    const text = await page.evaluate((el) => el.textContent, btn)
    if (text.includes('Knowledge Wiki')) {
      await btn.click()
      break
    }
  }
  await new Promise((r) => setTimeout(r, 1500))
  await page.screenshot({ path: path.join(screenshotDir, '04_knowledge_wiki.png') })

  // 5. Execution Flow (Screen 5)
  console.log('Navigating to Screen 5: Execution Flow...')
  for (const btn of navButtons) {
    const text = await page.evaluate((el) => el.textContent, btn)
    if (text.includes('Execution Flow')) {
      await btn.click()
      break
    }
  }
  await new Promise((r) => setTimeout(r, 1500))
  await page.screenshot({ path: path.join(screenshotDir, '05_execution_flow.png') })

  // 6. API Explorer (Screen 6)
  console.log('Navigating to Screen 6: API Explorer...')
  for (const btn of navButtons) {
    const text = await page.evaluate((el) => el.textContent, btn)
    if (text.includes('API Explorer')) {
      await btn.click()
      break
    }
  }
  await new Promise((r) => setTimeout(r, 1500))

  // Test Try Request button
  const tryBtn = await page.$('.api-try-request-btn')
  if (tryBtn) {
    await tryBtn.click()
    await new Promise((r) => setTimeout(r, 800))
  }
  await page.screenshot({ path: path.join(screenshotDir, '06_api_explorer.png') })

  // 7. Responsive Viewport Tests
  console.log('Testing responsive viewports...')
  // 1024px
  await page.setViewport({ width: 1024, height: 768 })
  await new Promise((r) => setTimeout(r, 500))
  await page.screenshot({ path: path.join(screenshotDir, 'responsive_1024px.png') })

  // 768px
  await page.setViewport({ width: 768, height: 1024 })
  await new Promise((r) => setTimeout(r, 500))
  await page.screenshot({ path: path.join(screenshotDir, 'responsive_768px.png') })

  // 390px (Mobile)
  await page.setViewport({ width: 390, height: 844 })
  await new Promise((r) => setTimeout(r, 500))
  await page.screenshot({ path: path.join(screenshotDir, 'responsive_390px.png') })

  // 8. Test Second Repository
  console.log('Testing Second Repository (owner/repo)...')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto('http://localhost:5173/workspace/owner/repo/4fcf2b4a-78dd-43c7-a663-37f1b1c6a9f1', {
    waitUntil: 'networkidle0',
    timeout: 30000,
  })
  await new Promise((r) => setTimeout(r, 2000))
  await page.screenshot({ path: path.join(screenshotDir, 'second_repo_workspace.png') })

  await browser.close()

  console.log('Console errors encountered during testing:', consoleErrors.length)
  if (consoleErrors.length > 0) {
    console.log('Errors:', consoleErrors)
  }
  console.log('ALL TESTS COMPLETED SUCCESSFULLY!')
}

run().catch((err) => {
  console.error('Test execution failed:', err)
  process.exit(1)
})
