import runpy
from pathlib import Path
import unittest
from unittest.mock import patch
from types import SimpleNamespace

bridge = runpy.run_path(str(Path(__file__).resolve().parents[1]/'bin/herdr-local-dsh'))

class Harness(unittest.TestCase):
    def test_read_only_has_no_web_and_model_is_local(self):
        data = {x['id']:x for x in bridge['patch']('test')}
        self.assertTrue(data['tool-web']['disabled'])
        self.assertEqual(data['agent-default-model']['config']['provider'],'herdr-local')
        self.assertNotIn('web',data)

    def test_search_is_not_deepseek(self):
        data = {x['id']:x for x in bridge['patch']('test','provider.mjs') if 'id' in x}
        self.assertTrue(data['web-search-deepseek']['disabled'])
        self.assertEqual(data['web']['config']['searchProvider'],'hualun-bing')
        self.assertNotIn('tool-web',data)

    def test_search_query_only(self):
        response = b'<rss><channel><item><link>https://example.org/</link><title>Site</title></item></channel></rss>'
        with patch('subprocess.run',return_value=SimpleNamespace(stdout=response)) as mock:
            self.assertEqual(bridge['public_search']('test query')['sources'][0]['title'],'Site')
            self.assertTrue(mock.call_args.args[0][-1].endswith('q=test+query'))
            with self.assertRaises(ValueError):
                bridge['public_search']('/' + '/'.join(('Users','private','notes')))
            self.assertEqual(mock.call_count,1)
