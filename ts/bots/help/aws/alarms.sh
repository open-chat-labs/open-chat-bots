#!/bin/sh
# Makes HelpBot's alarms, or updates them: they count the JSON lines it logs, and email whoever
# subscribes to the SNS topic `oc-help-bot`. Run once by hand, after the log group's made:
#   ./aws/alarms.sh you@example.com
set -eu
export AWS_REGION=us-east-1
TOPIC=$(aws sns create-topic --name oc-help-bot --query TopicArn --output text)
aws sns subscribe --topic-arn "$TOPIC" --protocol email --notification-endpoint "$1" > /dev/null

# alarm <name> <filter> <period in seconds> <comparison> <threshold> <what no lines means> <description>
alarm() {
    aws logs put-metric-filter --log-group-name /oc/help-bot --filter-name "$1" \
        --filter-pattern "$2" \
        --metric-transformations "metricName=$1,metricNamespace=HelpBot,metricValue=1"
    aws cloudwatch put-metric-alarm --alarm-name "oc-help-bot-$1" --alarm-description "$7" \
        --namespace HelpBot --metric-name "$1" --statistic Sum --period "$3" --evaluation-periods 1 \
        --comparison-operator "$4" --threshold "$5" --treat-missing-data "$6" \
        --alarm-actions "$TOPIC" --ok-actions "$TOPIC"
}
alarm down '{ $.event = "heartbeat" }' 900 LessThanThreshold 1 breaching \
    "HelpBot hasn't logged that it's running for 15 minutes"
alarm openai-failing '{ $.outcome = "pages_failed" }' 900 GreaterThanOrEqualToThreshold 3 notBreaching \
    "OpenAI failed 3 questions in 15 minutes, so people got links instead of answers"
alarm budget-spent '{ $.outcome = "pages_day" || $.outcome = "pages_month" }' 3600 GreaterThanOrEqualToThreshold 1 notBreaching \
    "HelpBot's budget for the day or month is spent, so people get links instead of answers"
echo "Done. Confirm the subscription in the email AWS has sent."
