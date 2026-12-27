// Where parts links go. Fill in amazonTag to earn affiliate commission; the disclosure below then shows by itself.
export const amazonTag = ''
export const shops = {
  Amazon: q => `https://www.amazon.com/s?k=${encodeURIComponent(q)}${amazonTag ? `&tag=${encodeURIComponent(amazonTag)}` : ''}`,
  AliExpress: q => `https://www.aliexpress.com/w/wholesale-${encodeURIComponent(q.replace(/\s+/g, '-'))}.html`,
  'Digi-Key': q => `https://www.digikey.com/en/products/result?keywords=${encodeURIComponent(q)}`,
  Adafruit: q => `https://www.adafruit.com/?q=${encodeURIComponent(q)}`,
}
export const disclosure = amazonTag ? 'As an Amazon Associate, Caddy earns from qualifying purchases.' : ''
