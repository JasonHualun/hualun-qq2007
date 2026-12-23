import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'mods/hualun-chat/bin'))
import codex_predict as cp


class PredictionTest(unittest.TestCase):
    def test_turn_identity(self):
        rows = []
        def add(kind, **payload):
            rows.append(json.dumps(dict(type=kind,payload=payload,timestamp='2026-12-20T04:00:00.123Z')))
            with patch.object(cp.talk, '_codex_read', return_value='\n'.join(rows)):
                result = cp.talk.run_codex(0,'',exact_file=__file__)
                self.assertEqual(result['predictionFinishedAt'], 1797739200123 if result['predictionSource'] else None)
                return result['predictionSource']
        add('session_meta',id='sid',thread_source='user',model_provider='openai')
        add('event_msg',type='task_started',turn_id='tid',collaboration_mode_kind='default')
        add('turn_context',model='gpt-6.3-astra')
        self.assertEqual(add('event_msg',type='task_complete',turn_id='tid',last_agent_message='ok'),['sid','tid'])
        self.assertIsNone(add('event_msg',type='task_started',turn_id='new',collaboration_mode_kind='plan'))
        self.assertIsNone(add('event_msg',type='task_complete',turn_id='new',last_agent_message='ok'))

    def test_resume_sample_and_stale_result(self):
        model='gpt-6.3-astra'
        calls=[]
        def rpc(proc,deadline,num,method,**kwargs):
            calls.append(method)
            if num==2:
                return dict(modelProvider='openai',model=model,thread=dict(id='s',turns=[dict(id='t',status='completed')]))
            if num==3:
                self.assertTrue(kwargs['disableMcp'])
                self.assertEqual(kwargs['prompt'],'fixture prompt')
                return dict(sourceTurnId='t',text=json.dumps(dict(suggestion='下一步如何验证？')))
        def run(current):
            with patch.object(cp,'rpc',side_effect=rpc):
                return cp.sample(None,Path('test.jsonl'),'s','t',model,dict(prompt_with_schema='fixture prompt'),current)
        self.assertEqual(run(lambda:True),'下一步如何验证？')
        self.assertEqual(calls,['initialize','initialized','thread/resume','thread/sample'])
        calls.clear()
        self.assertIsNone(run(lambda:False))
        self.assertNotIn('thread/sample',calls)
        self.assertIsNone(run(iter([True,False]).__next__))

    def test_no_account_mixing(self):
        with patch.object(Path,'read_bytes',return_value=b'{"tokens":{"account_id":"different"}}'), patch.object(cp.urllib.request,'build_opener') as request:
            with self.assertRaises(ValueError):
                cp.official_config('original')
            request.assert_not_called()

    def test_schema_fallback(self):
        self.assertIn('"suggestion"',cp.prediction_prompt(dict(prompt='sample')))
        with self.assertRaises(ValueError):
            cp.prediction_prompt({})
