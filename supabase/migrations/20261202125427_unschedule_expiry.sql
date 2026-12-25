-- The showcase records orders already paid in Quick Resto, so nothing is left unpaid to expire.
select cron.unschedule(jobid) from cron.job where jobname = 'expire-unpaid';
