# Selenium
kind=page trashed=False parent=Nyka
props={}


# Selenium: Usage Guide
Selenium is an open-source framework for automating web browsers. It is mainly used for testing web apps, scraping dynamic pages, and repetitive browser tasks.

## Components
- Selenium WebDriver: the API you code against. Each browser has its own driver (ChromeDriver, GeckoDriver for Firefox, EdgeDriver).
- Selenium IDE: a browser extension for recording and replaying simple tests.
- Selenium Grid: runs tests in parallel across many machines and browsers.

## Install
pip install selenium
Selenium 4.6+ downloads the matching driver automatically (Selenium Manager), so you usually don't need to install ChromeDriver yourself.

## Basic example (Python)
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC

driver = webdriver.Chrome()
driver.get("https://example.com")
print(driver.title)

search = driver.find_element(By.NAME, "q")
search.send_keys("selenium")
search.submit()

WebDriverWait(driver, 10).until(EC.title_contains("selenium"))
driver.quit()

## Locating elements
- By.ID, By.NAME, By.CLASS_NAME, By.TAG_NAME
- By.CSS_SELECTOR and By.XPATH for complex queries
- By.LINK_TEXT and By.PARTIAL_LINK_TEXT for links

## Common actions
- driver.get(url): open a page
- element.click(), element.send_keys(text), element.clear()
- element.text, element.get_attribute("href")
- driver.back(), driver.refresh(), driver.switch_to.frame(...), driver.switch_to.window(...)
- driver.save_screenshot("shot.png")

## Waits
- Implicit wait: driver.implicitly_wait(5) applies to every lookup.
- Explicit wait (recommended): WebDriverWait with expected_conditions waits for a specific condition.
- Avoid time.sleep() except for debugging.

## Explicit waits in detail
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.common.by import By

wait = WebDriverWait(driver, 10)
button = wait.until(EC.element_to_be_clickable((By.ID, "submit")))
button.click()
- WebDriverWait(driver, 10) polls for up to 10 seconds, then raises TimeoutException.
- Common conditions: presence_of_element_located, visibility_of_element_located, element_to_be_clickable, text_to_be_present_in_element, title_contains.

## Switching windows and frames
- driver.window_handles: list of all open window IDs.
- driver.current_window_handle: the ID of the window you are on. Save it before opening a new tab.
- driver.switch_to.window(handle): move to another tab or window.
- driver.switch_to.frame(element_or_name): move into an iframe. Use driver.switch_to.default_content() to return to the main page.
- driver.switch_to.parent_frame(): move up one frame level.
main = driver.current_window_handle
driver.find_element(By.LINK_TEXT, "Help").click()
WebDriverWait(driver, 10).until(EC.number_of_windows_to_be(2))

for handle in driver.window_handles:
    if handle != main:
        driver.switch_to.window(handle)
        break

driver.switch_to.default_content()

## Headless mode
from selenium.webdriver.chrome.options import Options

opts = Options()
opts.add_argument("--headless=new")
driver = webdriver.Chrome(options=opts)

## Best practices
- Always call driver.quit() (use try/finally or a context manager) to close the browser.
- Prefer stable locators such as IDs or data-testid attributes.
- Use the Page Object Model to keep locators and actions out of test logic.
- Use explicit waits instead of fixed sleeps.
- Run tests headless in CI.

## Other languages
Selenium bindings also exist for Java, C#, JavaScript, Ruby, and Kotlin, with the same core concepts.
