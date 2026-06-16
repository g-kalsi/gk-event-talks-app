import os
import requests
import xml.etree.ElementTree as ET
from flask import Flask, jsonify, render_template, request

app = Flask(__name__, static_folder='static', template_folder='templates')

FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"

def fetch_and_parse_feed():
    try:
        # Fetch the feed XML
        headers = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
        }
        response = requests.get(FEED_URL, headers=headers, timeout=10)
        response.raise_for_status()
        
        # Parse XML
        xml_data = response.content
        root = ET.fromstring(xml_data)
        
        # Atom feed namespace
        ns = {'atom': 'http://www.w3.org/2005/Atom'}
        
        feed_title = root.find('atom:title', ns)
        feed_title_text = feed_title.text if feed_title is not None else "BigQuery Release Notes"
        
        entries = []
        for entry in root.findall('atom:entry', ns):
            title_elem = entry.find('atom:title', ns)
            date_str = title_elem.text if title_elem is not None else "Unknown Date"
            
            id_elem = entry.find('atom:id', ns)
            entry_id = id_elem.text if id_elem is not None else ""
            
            updated_elem = entry.find('atom:updated', ns)
            updated_str = updated_elem.text if updated_elem is not None else ""
            
            link_elem = entry.find("atom:link[@rel='alternate']", ns)
            link_url = link_elem.attrib['href'] if link_elem is not None else ""
            
            content_elem = entry.find('atom:content', ns)
            content_html = content_elem.text if content_elem is not None else ""
            
            entries.append({
                'id': entry_id,
                'date': date_str,
                'updated': updated_str,
                'link': link_url,
                'content': content_html
            })
            
        return {
            'success': True,
            'title': feed_title_text,
            'entries': entries
        }
    except Exception as e:
        return {
            'success': False,
            'error': str(e)
        }

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/releases')
def get_releases():
    data = fetch_and_parse_feed()
    if data['success']:
        return jsonify(data)
    else:
        return jsonify({'error': data['error']}), 500

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5001))
    app.run(host='0.0.0.0', port=port, debug=True)
